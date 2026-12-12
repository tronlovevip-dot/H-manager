package com.nitro.hotspot.data.repository

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.AggregatedUsageSummaryEntity
import com.nitro.hotspot.data.local.CustomerVoucherUsageEntity
import com.nitro.hotspot.data.local.DailyUsageEntity
import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.local.DbSizeHistoryEntity
import com.nitro.hotspot.data.local.LocalCustomerEntity
import com.nitro.hotspot.data.local.LocalSupportMessageEntity
import com.nitro.hotspot.data.local.LocalSupportThreadEntity
import com.nitro.hotspot.data.local.NitroDatabase
import com.nitro.hotspot.data.local.PrizeVoucherEntity
import com.nitro.hotspot.data.local.UsedVoucherEntity
import com.nitro.hotspot.data.local.WheelWinnerEntity
import com.nitro.hotspot.data.local.WinnerTombstoneEntity
import com.nitro.hotspot.data.model.DbCleanupResult
import com.nitro.hotspot.data.model.DbSizeSummary
import com.nitro.hotspot.data.model.LegacyMigrationCounts
import com.nitro.hotspot.data.model.LegacyMigrationSummary
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.isMtSuperAdminEmail
import com.nitro.hotspot.security.NitroKeystoreManager
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.NormalizeInputOptions
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * NITRO DATABASE CONTROL Engine (Master Database Lifecycle, 900MB Cap, .nitrobak, Reset & Migration):
 * - Measures real Room SQLite main + WAL + SHM file bytes against 900 MB cap.
 * - Executes oldest-25% cleanup with pre-aggregation, WAL checkpoint TRUNCATE, and VACUUM on Dispatchers.IO.
 * - Exports and restores PBKDF2 + AES-256-GCM `.nitrobak` encrypted master backups.
 * - Performs MT-verified full database reset updating `/sync_meta/reset_epoch`.
 * - Performs safe 1-time legacy Firestore migration with zero auto-deletion.
 */
class DatabaseControlRepository(
    context: Context,
    private val database: NitroDatabase,
    private val hybridSyncRepository: HybridSyncRepository
) {
    private val appContext = context.applicationContext
    private val syncDao = database.nitroLocalSyncDao()
    private val dailyUsageDao = database.dailyUsageDao()
    private val sessionDao = database.usageSessionDao()
    private val firebaseAuth: FirebaseAuth by lazy { FirebaseAuth.getInstance() }
    private val firestore: FirebaseFirestore by lazy {
        val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
        val app = FirebaseApp.getInstance()
        if (dbId.isNotEmpty() && dbId != "(default)") {
            FirebaseFirestore.getInstance(app, dbId)
        } else {
            FirebaseFirestore.getInstance(app)
        }
    }

    val opsLogsFlow: Flow<List<DbOperationLogEntity>> = syncDao.observeDbOpsLog()
    val sizeHistoryFlow: Flow<List<DbSizeHistoryEntity>> = syncDao.observeDbSizeHistory()

    suspend fun measureRealDatabaseSize(): DbSizeSummary = withContext(Dispatchers.IO) {
        val dbFile: File = appContext.getDatabasePath(NitroDatabase.DB_FILE_NAME)
        val walFile = File("${dbFile.absolutePath}-wal")
        val shmFile = File("${dbFile.absolutePath}-shm")

        val dbBytes = if (dbFile.exists()) dbFile.length() else 0L
        val walBytes = if (walFile.exists()) walFile.length() else 0L
        val shmBytes = if (shmFile.exists()) shmFile.length() else 0L
        val total = dbBytes + walBytes + shmBytes

        val cap = HybridSyncMath.computeDbCapEvaluation(total)
        val counts = linkedMapOf(
            "customers" to syncDao.getLocalCustomers().size,
            "customer_voucher_usages" to syncDao.getCustomerVoucherUsages().size,
            "daily_usage" to dailyUsageDao.countUsage(),
            "used_vouchers" to syncDao.getUsedVouchers().size,
            "used_voucher_sessions" to syncDao.getUsedVoucherSessions().size,
            "usage_sessions" to sessionDao.countSessions(),
            "prize_vouchers" to syncDao.getPrizeVouchers().size,
            "wheel_winners" to syncDao.getWheelWinners().size,
            "winner_tombstones" to syncDao.getWinnerTombstones().size,
            "support_messages" to syncDao.countSupportMessages(),
            "sync_outbox" to syncDao.getPendingOutbox().size,
            "db_ops_log" to syncDao.getDbOpsLog().size
        )

        DbSizeSummary(
            dbFileBytes = dbBytes,
            walFileBytes = walBytes,
            shmFileBytes = shmBytes,
            totalBytes = total,
            maxBytes = cap.maxBytes,
            percentUsed = cap.percentUsed,
            nearLimit = cap.nearLimit,
            overLimit = cap.overLimit,
            tableRowCounts = counts,
            measuredAtMillis = System.currentTimeMillis()
        )
    }

    suspend fun recordSizeSnapshot(relayEstimatedBytes: Long = 0L): DbSizeSummary =
        withContext(Dispatchers.IO) {
            val measured = measureRealDatabaseSize()
            syncDao.insertDbSizeHistory(
                DbSizeHistoryEntity(
                    totalBytes = measured.totalBytes,
                    relayEstimatedBytes = relayEstimatedBytes,
                    recordedAtMillis = measured.measuredAtMillis
                )
            )
            measured
        }

    suspend fun checkAndEnforce900MbCap(activeVoucherCode: String? = null): DbCleanupResult? =
        withContext(Dispatchers.IO) {
            val size = measureRealDatabaseSize()
            if (!size.overLimit) return@withContext null
            cleanupOldest25Percent(
                activeVoucherCode = activeVoucherCode,
                cleanupType = "auto_900mb_cap",
                reason = "تجاوز الحد الأقصى لحجم قاعدة البيانات المحلية (900 MB)"
            )
        }

    suspend fun cleanupOldest25Percent(
        activeVoucherCode: String? = null,
        cleanupType: String = "manual",
        reason: String = "تنظيف يدوي ذكي لأقدم 25% من سجلات الاستخدام التاريخية"
    ): DbCleanupResult = withContext(Dispatchers.IO) {
        val beforeSize = measureRealDatabaseSize()
        val dailyList = dailyUsageDao.getAllUsageOldestFirst().map { it.toDomain() }
        val usedVouchers = syncDao.getUsedVouchers().map { it.toDomain() }
        val usedSessions = syncDao.getUsedVoucherSessions().map { it.toDomain() }

        val plan = HybridSyncMath.buildOldest25PercentCleanupPlan(
            totalDbBytes = beforeSize.totalBytes,
            activeVoucherCode = activeVoucherCode,
            dailyUsage = dailyList,
            usedVouchers = usedVouchers,
            voucherSessions = usedSessions,
            forceAtLeastOneIfEligible = cleanupType == "manual"
        )

        if (plan.deletedRecordsCount > 0) {
            val now = System.currentTimeMillis()
            syncDao.insertAggregatedUsageSummary(
                AggregatedUsageSummaryEntity(
                    id = "agg_$now",
                    periodLabel = plan.aggregatedPeriodLabel,
                    totalBytes = plan.aggregatedTotalBytes,
                    totalSeconds = plan.aggregatedTotalSeconds,
                    vouchersCount = plan.aggregatedVouchersCount,
                    prunedAtMillis = now
                )
            )
            if (plan.dailyDatesToDelete.isNotEmpty()) {
                dailyUsageDao.deleteByDates(plan.dailyDatesToDelete)
            }
            if (plan.sessionIdsToDelete.isNotEmpty()) {
                syncDao.deleteUsedVoucherSessionsByIds(plan.sessionIdsToDelete)
            }
            if (plan.usedVoucherIdsToDelete.isNotEmpty()) {
                syncDao.deleteUsedVouchersByIds(plan.usedVoucherIdsToDelete)
            }
            // Also prune oldest 25% of ended UsageSessionEntity if no other eligible rows matched
            val endedAppSessions = sessionDao.getEndedSessionsOldestFirst()
            if (endedAppSessions.isNotEmpty()) {
                val sliceCount = maxOf(1, (endedAppSessions.size * 0.25).toInt())
                sessionDao.deleteSessionsByIds(endedAppSessions.take(sliceCount).map { it.id })
            }
        }

        // Reclaim SQLite WAL & free pages strictly on Dispatchers.IO
        runCatching {
            val sqlDb = database.openHelper.writableDatabase
            sqlDb.query("PRAGMA wal_checkpoint(TRUNCATE)").close()
            sqlDb.execSQL("VACUUM")
        }

        val afterSize = measureRealDatabaseSize()
        val actualFreed = maxOf(0L, beforeSize.totalBytes - afterSize.totalBytes)
        val reportedFreed = maxOf(actualFreed, plan.estimatedFreedBytes)
        val now = System.currentTimeMillis()

        syncDao.insertDbOpLog(
            DbOperationLogEntity(
                id = "op_clean_$now",
                operationType = cleanupType,
                reason = reason,
                sizeBeforeBytes = beforeSize.totalBytes,
                sizeAfterBytes = afterSize.totalBytes,
                freedBytes = reportedFreed,
                deletedRecordsCount = plan.deletedRecordsCount,
                details = "حُذف ${plan.deletedRecordsCount} سجل تاريخي (${plan.aggregatedPeriodLabel}) بعد حفظ الملخص الإحصائي دون مساس بالعملاء أو الجوائز أو الدعم.",
                timestampMillis = now
            )
        )

        recordSizeSnapshot(0L)

        DbCleanupResult(
            sizeBeforeBytes = beforeSize.totalBytes,
            sizeAfterBytes = afterSize.totalBytes,
            freedBytes = reportedFreed,
            deletedRecordsCount = plan.deletedRecordsCount,
            aggregatedPeriodLabel = plan.aggregatedPeriodLabel,
            cleanupType = cleanupType
        )
    }

    suspend fun exportEncryptedMasterBackup(password: String): Result<String> =
        withContext(Dispatchers.IO) {
            return@withContext try {
                val customers = syncDao.getLocalCustomers()
                val customerVouchers = syncDao.getCustomerVoucherUsages()
                val daily = dailyUsageDao.getAllUsageOldestFirst()
                val usedVouchers = syncDao.getUsedVouchers()
                val prizes = syncDao.getPrizeVouchers()
                val winnerTombstones = syncDao.getWinnerTombstones()
                val tombIds = winnerTombstones.map { it.winId }.toSet()
                val winners = syncDao.getWheelWinners().filter { it.id !in tombIds }
                val threads = syncDao.getSupportThreads()
                val logs = syncDao.getDbOpsLog()
                val aggregations = syncDao.getAggregatedUsageSummaries()

                val messagesArr = JSONArray()
                for (t in threads) {
                    syncDao.getSupportMessagesForThread(t.uid).forEach { m ->
                        messagesArr.put(
                            JSONObject().apply {
                                put("id", m.id)
                                put("threadUid", m.threadUid)
                                put("senderId", m.senderId)
                                put("isAdmin", m.isAdmin)
                                put("text", m.text)
                                put("timestampMillis", m.timestampMillis)
                            }
                        )
                    }
                }

                val root = JSONObject().apply {
                    put("schemaVersion", 7)
                    put("exportedAtMillis", System.currentTimeMillis())
                    put("resetEpoch", hybridSyncRepository.getActiveResetEpoch())
                    put("customers", JSONArray().apply {
                        customers.forEach { c ->
                            put(
                                JSONObject().apply {
                                    put("uid", c.uid)
                                    put("fullName", c.fullName)
                                    put("email", c.email)
                                    put("phone", c.phone)
                                    put("role", c.role)
                                    put("isDeleted", c.isDeleted)
                                    put("remainingAttempts", c.remainingAttempts)
                                    put("activeVoucher", c.activeVoucher)
                                    put("bytesUsedTotal", c.bytesUsedTotal)
                                    put("remainBytesTotal", c.remainBytesTotal)
                                    put("createdAtMillis", c.createdAtMillis)
                                }
                            )
                        }
                    })
                    put("dailyUsage", JSONArray().apply {
                        daily.forEach { d ->
                            put(
                                JSONObject().apply {
                                    put("date", d.date)
                                    put("voucherCode", d.voucherCode)
                                    put("bytesUsed", d.bytesUsed)
                                    put("secondsUsed", d.secondsUsed)
                                    put("downloadBytes", d.downloadBytes)
                                    put("uploadBytes", d.uploadBytes)
                                    put("remainBytes", d.remainBytes)
                                }
                            )
                        }
                    })
                    put("usedVouchers", JSONArray().apply {
                        usedVouchers.forEach { v ->
                            put(
                                JSONObject().apply {
                                    put("id", v.id)
                                    put("voucherCode", v.voucherCode)
                                    put("maskedCode", v.maskedCode)
                                    put("packageName", v.packageName)
                                    put("speedProfile", v.speedProfile)
                                    put("status", v.status)
                                    put("firstLoginAtMillis", v.firstLoginAtMillis)
                                    put("lastUsedAtMillis", v.lastUsedAtMillis)
                                    put("totalBytesUsed", v.totalBytesUsed)
                                    put("remainBytes", v.remainBytes)
                                    put("sessionsCount", v.sessionsCount)
                                }
                            )
                        }
                    })
                    put("prizes", JSONArray().apply {
                        prizes.forEach { p ->
                            put(
                                JSONObject().apply {
                                    put("id", p.id)
                                    put("codePlain", runCatching {
                                        NitroKeystoreManager.decryptPrizeCode(p.codeEncrypted)
                                    }.getOrDefault(""))
                                    put("codeHash", p.codeHash)
                                    put("maskedCode", p.maskedCode)
                                    put("speedProfile", p.speedProfile)
                                    put("status", p.status)
                                    put("createdAtMillis", p.createdAtMillis)
                                }
                            )
                        }
                    })
                    put("winnerTombstones", JSONArray().apply {
                        winnerTombstones.forEach { t ->
                            put(
                                JSONObject().apply {
                                    put("winId", t.winId)
                                    put("deletedAtMillis", t.deletedAtMillis)
                                    put("deletedByUid", t.deletedByUid)
                                    put("cloudDeleteStatus", t.cloudDeleteStatus)
                                    put("attempts", t.attempts)
                                    if (t.lastAttemptMillis != null) put("lastAttemptMillis", t.lastAttemptMillis)
                                    if (t.lastError != null) put("lastError", t.lastError)
                                }
                            )
                        }
                    })
                    put("winners", JSONArray().apply {
                        winners.forEach { w ->
                            put(
                                JSONObject().apply {
                                    put("id", w.id)
                                    put("uid", w.uid)
                                    put("userName", w.userName)
                                    put("userPhone", w.userPhone)
                                    put("sourceVoucher", w.sourceVoucher)
                                    put("prizeCodeMasked", w.prizeCodeMasked)
                                    put("prizeProfile", w.prizeProfile)
                                    put("gameTypeRaw", w.gameTypeRaw)
                                    put("wonAtMillis", w.wonAtMillis)
                                }
                            )
                        }
                    })
                    put("supportThreads", JSONArray().apply {
                        threads.forEach { t ->
                            put(
                                JSONObject().apply {
                                    put("uid", t.uid)
                                    put("userName", t.userName)
                                    put("userPhone", t.userPhone)
                                    put("lastMessage", t.lastMessage)
                                    put("lastMessageAtMillis", t.lastMessageAtMillis)
                                }
                            )
                        }
                    })
                    put("supportMessages", messagesArr)
                    put("aggregations", JSONArray().apply {
                        aggregations.forEach { a ->
                            put(
                                JSONObject().apply {
                                    put("id", a.id)
                                    put("periodLabel", a.periodLabel)
                                    put("totalBytes", a.totalBytes)
                                    put("totalSeconds", a.totalSeconds)
                                    put("vouchersCount", a.vouchersCount)
                                    put("prunedAtMillis", a.prunedAtMillis)
                                }
                            )
                        }
                    })
                    put("customerVoucherUsages", JSONArray().apply {
                        customerVouchers.forEach { cv ->
                            put(
                                JSONObject().apply {
                                    put("id", cv.id)
                                    put("uid", cv.uid)
                                    put("customerName", cv.customerName)
                                    put("voucherCode", cv.voucherCode)
                                    put("maskedCode", cv.maskedCode)
                                    put("packageName", cv.packageName)
                                    put("speedProfile", cv.speedProfile)
                                    put("status", cv.status)
                                    put("bytesUsed", cv.bytesUsed)
                                    put("downloadBytes", cv.downloadBytes)
                                    put("uploadBytes", cv.uploadBytes)
                                    put("secondsUsed", cv.secondsUsed)
                                    put("remainBytes", cv.remainBytes)
                                    put("sessionsCount", cv.sessionsCount)
                                    put("firstLoginAtMillis", cv.firstLoginAtMillis)
                                    put("lastUsedAtMillis", cv.lastUsedAtMillis)
                                    put("dailyBreakdownJson", cv.dailyBreakdownJson)
                                }
                            )
                        }
                    })
                    put("logsCount", logs.size)
                }.toString()

                val encrypted = NitroKeystoreManager.encryptNitroBackup(root, password)
                val size = measureRealDatabaseSize()
                val now = System.currentTimeMillis()
                syncDao.insertDbOpLog(
                    DbOperationLogEntity(
                        id = "op_bak_exp_$now",
                        operationType = "backup_export",
                        reason = "تصدير نسخة احتياطية مشفرة .nitrobak",
                        sizeBeforeBytes = size.totalBytes,
                        sizeAfterBytes = size.totalBytes,
                        freedBytes = 0L,
                        deletedRecordsCount = 0,
                        details = "تم تصدير ${customers.size} عميل و${prizes.size} جائزة و${winners.size} فائز بتشفير PBKDF2 + AES-GCM-256.",
                        timestampMillis = now
                    )
                )
                Result.success(encrypted)
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun restoreEncryptedMasterBackup(
        encryptedJson: String,
        password: String
    ): Result<Int> = withContext(Dispatchers.IO) {
        return@withContext try {
            val sizeBefore = measureRealDatabaseSize()
            val plain = NitroKeystoreManager.decryptNitroBackup(encryptedJson, password)
            val root = JSONObject(plain)
            var restored = 0
            val now = System.currentTimeMillis()

            val custArr = root.optJSONArray("customers") ?: JSONArray()
            for (i in 0 until custArr.length()) {
                val c = custArr.getJSONObject(i)
                val uid = c.optString("uid")
                if (uid.isBlank()) continue
                syncDao.upsertLocalCustomer(
                    LocalCustomerEntity(
                        uid = uid,
                        fullName = c.optString("fullName"),
                        email = c.optString("email"),
                        phone = c.optString("phone"),
                        role = c.optString("role", "user"),
                        isDeleted = c.optBoolean("isDeleted", false),
                        remainingAttempts = c.optInt("remainingAttempts", 3),
                        activeVoucher = c.optString("activeVoucher"),
                        bytesUsedTotal = c.optLong("bytesUsedTotal", 0L),
                        remainBytesTotal = c.optLong("remainBytesTotal", 0L),
                        createdAtMillis = c.optLong("createdAtMillis", now),
                        lastSyncedAtMillis = now,
                        syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                    )
                )
                restored++
            }

            val dailyArr = root.optJSONArray("dailyUsage") ?: JSONArray()
            for (i in 0 until dailyArr.length()) {
                val d = dailyArr.getJSONObject(i)
                val date = d.optString("date")
                if (date.isBlank()) continue
                dailyUsageDao.upsert(
                    DailyUsageEntity(
                        date = date,
                        voucherCode = d.optString("voucherCode"),
                        bytesUsed = d.optLong("bytesUsed", 0L),
                        secondsUsed = d.optLong("secondsUsed", 0L),
                        downloadBytes = d.optLong("downloadBytes", 0L),
                        uploadBytes = d.optLong("uploadBytes", 0L),
                        remainBytes = d.optLong("remainBytes", 0L),
                        updatedAtMillis = now
                    )
                )
                restored++
            }

            val prizeArr = root.optJSONArray("prizes") ?: JSONArray()
            for (i in 0 until prizeArr.length()) {
                val p = prizeArr.getJSONObject(i)
                val plainCode = p.optString("codePlain")
                if (plainCode.isBlank()) continue
                val hash = NitroKeystoreManager.sha256Hex(plainCode)
                if (syncDao.getPrizeByHash(hash) == null) {
                    syncDao.upsertPrizeVoucher(
                        PrizeVoucherEntity(
                            id = p.optString("id").ifBlank { "prz_$now$i" },
                            codeEncrypted = NitroKeystoreManager.encryptPrizeCode(plainCode),
                            codeHash = hash,
                            maskedCode = p.optString("maskedCode").ifBlank {
                                HybridSyncMath.maskUsedVoucherCode(plainCode)
                            },
                            speedProfile = p.optString("speedProfile", "هدية نيترو"),
                            status = p.optString("status", "AVAILABLE"),
                            createdAtMillis = p.optLong("createdAtMillis", now),
                            prizeCategory = p.optString("prizeCategory", "GAME_PRIZE").ifBlank { "GAME_PRIZE" }
                        )
                    )
                    restored++
                }
            }

            val tombArr = root.optJSONArray("winnerTombstones") ?: JSONArray()
            val incomingTombstones = mutableListOf<WinnerTombstoneEntity>()
            for (i in 0 until tombArr.length()) {
                val t = tombArr.getJSONObject(i)
                val winId = t.optString("winId").trim()
                if (winId.isEmpty()) continue
                incomingTombstones += WinnerTombstoneEntity(
                    winId = winId,
                    deletedAtMillis = t.optLong("deletedAtMillis", now),
                    deletedByUid = t.optString("deletedByUid", "mt-admin"),
                    cloudDeleteStatus = t.optString("cloudDeleteStatus", WinnerCloudDeleteStatus.PENDING.name),
                    attempts = t.optInt("attempts", 0),
                    lastAttemptMillis = if (t.has("lastAttemptMillis")) t.optLong("lastAttemptMillis") else null,
                    lastError = if (t.isNull("lastError")) null else t.optString("lastError")
                )
            }
            if (incomingTombstones.isNotEmpty()) {
                hybridSyncRepository.applyIncomingWinnerTombstones(incomingTombstones)
            }

            val winArr = root.optJSONArray("winners") ?: JSONArray()
            for (i in 0 until winArr.length()) {
                val w = winArr.getJSONObject(i)
                val id = w.optString("id").trim()
                if (id.isBlank() || syncDao.getWinnerTombstone(id) != null) continue
                syncDao.upsertWheelWinner(
                    WheelWinnerEntity(
                        id = id,
                        uid = w.optString("uid"),
                        userName = w.optString("userName"),
                        userPhone = w.optString("userPhone"),
                        sourceVoucher = w.optString("sourceVoucher"),
                        sourceProfile = w.optString("prizeProfile"),
                        prizeCodeMasked = w.optString("prizeCodeMasked", "••••"),
                        prizeProfile = w.optString("prizeProfile", "هدية نيترو"),
                        gameTypeRaw = w.optString("gameTypeRaw", "WHEEL"),
                        wonAtMillis = w.optLong("wonAtMillis", now)
                    )
                )
                restored++
            }

            val cvArr = root.optJSONArray("customerVoucherUsages") ?: JSONArray()
            for (i in 0 until cvArr.length()) {
                val cv = cvArr.getJSONObject(i)
                val id = cv.optString("id")
                val uid = cv.optString("uid")
                val vc = cv.optString("voucherCode")
                if (id.isBlank() || uid.isBlank() || vc.isBlank()) continue
                syncDao.upsertCustomerVoucherUsage(
                    CustomerVoucherUsageEntity(
                        id = id,
                        uid = uid,
                        customerName = cv.optString("customerName"),
                        voucherCode = vc,
                        maskedCode = cv.optString("maskedCode", HybridSyncMath.maskUsedVoucherCode(vc)),
                        packageName = cv.optString("packageName", "غير محددة"),
                        speedProfile = cv.optString("speedProfile", "—"),
                        status = cv.optString("status", UsedVoucherStatus.ENDED.name),
                        bytesUsed = cv.optLong("bytesUsed", 0L),
                        downloadBytes = cv.optLong("downloadBytes", 0L),
                        uploadBytes = cv.optLong("uploadBytes", 0L),
                        secondsUsed = cv.optLong("secondsUsed", 0L),
                        remainBytes = cv.optLong("remainBytes", 0L),
                        sessionsCount = cv.optInt("sessionsCount", 1),
                        firstLoginAtMillis = cv.optLong("firstLoginAtMillis", now),
                        lastUsedAtMillis = cv.optLong("lastUsedAtMillis", now),
                        dailyBreakdownJson = cv.optString("dailyBreakdownJson", "{}")
                    )
                )
                restored++
            }

            val sizeAfter = measureRealDatabaseSize()
            syncDao.insertDbOpLog(
                DbOperationLogEntity(
                    id = "op_bak_imp_$now",
                    operationType = "backup_restore",
                    reason = "استيراد نسخة احتياطية مشفرة .nitrobak",
                    sizeBeforeBytes = sizeBefore.totalBytes,
                    sizeAfterBytes = sizeAfter.totalBytes,
                    freedBytes = 0L,
                    deletedRecordsCount = 0,
                    details = "تمت استعادة $restored سجل من النسخة الاحتياطية المشفرة بنجاح.",
                    timestampMillis = now
                )
            )
            Result.success(restored)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * DANGER ZONE: Re-authenticates MT password + verifies exact phrase "RESET NITRO DATABASE",
     * clears operational local DB tables, increments `/sync_meta/reset_epoch`, and logs the reset.
     */
    suspend fun resetMasterDatabaseSafely(
        mtPassword: String,
        typedPhrase: String,
        warningAcknowledged: Boolean
    ): Result<Long> = withContext(Dispatchers.IO) {
        val user = firebaseAuth.currentUser
            ?: return@withContext Result.failure(SecurityException("لا توجد جلسة مدير مسجلة."))
        if (!isMtSuperAdminEmail(user.email)) {
            return@withContext Result.failure(SecurityException("التصفير محصور بحساب المدير MT فقط."))
        }

        val reauthOk = runCatching {
            val cred = EmailAuthProvider.getCredential(user.email!!, mtPassword)
            user.reauthenticate(cred).await()
            true
        }.getOrDefault(false)

        val validation = HybridSyncMath.validateResetConfirmation(
            typedPhrase = typedPhrase,
            reauthVerified = reauthOk,
            warningAcknowledged = warningAcknowledged
        )
        if (!validation.valid) {
            return@withContext Result.failure(IllegalArgumentException(validation.error))
        }

        val beforeSize = measureRealDatabaseSize()
        val prevEpoch = hybridSyncRepository.getActiveResetEpoch()
        val nextEpoch = prevEpoch + 1L

        runCatching {
            hybridSyncRepository.publishResetEpochToCloud(user.uid, nextEpoch)
        }
        hybridSyncRepository.setActiveResetEpoch(nextEpoch)

        dailyUsageDao.clearAll()
        syncDao.clearUsedVouchers()
        syncDao.clearUsedVoucherSessions()
        syncDao.clearCustomerVoucherUsages()
        syncDao.clearPrizeVouchers()
        syncDao.clearWheelWinners()
        syncDao.clearWinnerTombstones()
        syncDao.clearLocalCustomers()
        syncDao.clearTombstones()
        syncDao.clearSupportMessages()
        syncDao.clearSupportThreads()
        syncDao.clearOutbox()
        syncDao.clearProcessedEvents()
        syncDao.clearAggregatedUsageSummaries()
        syncDao.clearDbSizeHistory()

        runCatching {
            val sqlDb = database.openHelper.writableDatabase
            sqlDb.query("PRAGMA wal_checkpoint(TRUNCATE)").close()
            sqlDb.execSQL("VACUUM")
        }

        val afterSize = measureRealDatabaseSize()
        val now = System.currentTimeMillis()
        syncDao.insertDbOpLog(
            DbOperationLogEntity(
                id = "op_reset_$now",
                operationType = "database_reset",
                reason = "تصفير شامل لقاعدة البيانات المحلية بتفويض المدير MT",
                sizeBeforeBytes = beforeSize.totalBytes,
                sizeAfterBytes = afterSize.totalBytes,
                freedBytes = maxOf(0L, beforeSize.totalBytes - afterSize.totalBytes),
                deletedRecordsCount = 0,
                details = "تمت إعادة تعيين قاعدة البيانات ورفع reset_epoch إلى $nextEpoch لحجب الأحداث القديمة.",
                timestampMillis = now
            )
        )
        Result.success(nextEpoch)
    }

    suspend fun inspectLegacyFirestoreCounts(): LegacyMigrationCounts = withContext(Dispatchers.IO) {
        val usersSnap = firestore.collection("users").get(Source.SERVER).await()
        val winnersSnap = firestore.collection("game_winners").get(Source.SERVER).await()
        val chatsSnap = firestore.collection("chats").get(Source.SERVER).await()

        var dailyCount = 0
        var vouchersCount = 0
        for (u in usersSnap.documents) {
            dailyCount += firestore.collection("users").document(u.id).collection("daily_usage").get(Source.SERVER).await().size()
            vouchersCount += firestore.collection("users").document(u.id).collection("vouchers").get(Source.SERVER).await().size()
        }

        var msgCount = 0
        for (c in chatsSnap.documents) {
            msgCount += firestore.collection("chats").document(c.id).collection("messages").get(Source.SERVER).await().size()
        }

        LegacyMigrationCounts(
            users = usersSnap.size(),
            dailyUsage = dailyCount,
            vouchers = vouchersCount,
            gameWinners = winnersSnap.size(),
            chatThreads = chatsSnap.size(),
            chatMessages = msgCount
        )
    }

    /**
     * One-time safe migration from legacy Cloud Firestore collections into MT's local Room Master DB.
     * Preserves Firebase UIDs, document IDs, and relationships; NEVER deletes cloud records automatically.
     */
    suspend fun migrateLegacyFirestoreToLocalMaster(): LegacyMigrationSummary =
        withContext(Dispatchers.IO) {
            val sizeBefore = measureRealDatabaseSize()
            val preCounts = inspectLegacyFirestoreCounts()
            val errors = mutableListOf<String>()
            val now = System.currentTimeMillis()

            val usersSnap = firestore.collection("users").get(Source.SERVER).await()
            for (u in usersSnap.documents) {
                runCatching {
                    val uid = u.getString("uid") ?: u.id
                    val dSnap = firestore.collection("users").document(u.id).collection("daily_usage").get(Source.SERVER).await()
                    val vSnap = firestore.collection("users").document(u.id).collection("vouchers").get(Source.SERVER).await()

                    var totalBytes = 0L
                    var lastVoucher = ""
                    var lastRemain = 0L
                    for (ds in dSnap.documents) {
                        val date = ds.getString("date") ?: ds.id
                        val b = ds.getLong("bytes_used") ?: 0L
                        val s = ds.getLong("seconds_used") ?: 0L
                        val vc = ds.getString("voucher_code").orEmpty()
                        val rb = ds.getLong("remain_bytes") ?: 0L
                        totalBytes += b
                        if (vc.isNotBlank()) lastVoucher = vc
                        lastRemain = rb
                        dailyUsageDao.upsert(
                            DailyUsageEntity(
                                date = date,
                                voucherCode = vc,
                                bytesUsed = b,
                                secondsUsed = s,
                                downloadBytes = b,
                                uploadBytes = 0L,
                                remainBytes = rb,
                                updatedAtMillis = now
                            )
                        )
                    }

                    val fullName = u.getString("full_name").orEmpty()
                    for (vs in vSnap.documents) {
                        val code = vs.getString("voucher_code") ?: vs.id
                        val statusStr = when (vs.getString("status")) {
                            "ACTIVE" -> "ACTIVE"
                            "EXHAUSTED" -> "EXHAUSTED"
                            else -> "ENDED"
                        }
                        val firstMs = vs.getTimestamp("saved_at")?.toDate()?.time ?: now
                        val lastMs = vs.getTimestamp("updated_at")?.toDate()?.time ?: now
                        val spd = vs.getString("speed_profile").orEmpty()
                        val pkg = spd.ifBlank { "ترحيل سحابي" }
                        val remB = vs.getLong("remain_bytes") ?: 0L
                        syncDao.upsertUsedVoucher(
                            UsedVoucherEntity(
                                id = "uv_${vs.id}",
                                voucherCode = code,
                                maskedCode = HybridSyncMath.maskUsedVoucherCode(code),
                                packageName = pkg,
                                speedProfile = spd,
                                status = statusStr,
                                firstLoginAtMillis = firstMs,
                                lastUsedAtMillis = lastMs,
                                totalBytesUsed = 0L,
                                downloadBytesUsed = 0L,
                                uploadBytesUsed = 0L,
                                remainBytes = remB,
                                sessionsCount = 1
                            )
                        )
                        val cleanCode = HotspotLogic.normalizeCardInput(
                            code,
                            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
                        ).trim().uppercase()
                        if (cleanCode.isNotEmpty()) {
                            syncDao.upsertCustomerVoucherUsage(
                                CustomerVoucherUsageEntity(
                                    id = "${uid}__$cleanCode",
                                    uid = uid,
                                    customerName = fullName,
                                    voucherCode = cleanCode,
                                    maskedCode = HybridSyncMath.maskUsedVoucherCode(cleanCode),
                                    packageName = pkg,
                                    speedProfile = spd.ifBlank { "—" },
                                    status = statusStr,
                                    remainBytes = remB,
                                    firstLoginAtMillis = firstMs,
                                    lastUsedAtMillis = lastMs
                                )
                            )
                        }
                    }

                    // Fold daily usage per voucher into customer_voucher_usages for legacy multi-use analysis
                    for (ds in dSnap.documents) {
                        val date = ds.getString("date") ?: ds.id
                        val vc = ds.getString("voucher_code").orEmpty()
                        val cleanVc = HotspotLogic.normalizeCardInput(
                            vc,
                            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
                        ).trim().uppercase()
                        if (cleanVc.isEmpty()) continue
                        val b = ds.getLong("bytes_used") ?: 0L
                        val s = ds.getLong("seconds_used") ?: 0L
                        val rb = ds.getLong("remain_bytes") ?: 0L
                        val cvKey = "${uid}__$cleanVc"
                        val prevCvu = syncDao.getCustomerVoucherUsage(cvKey)
                        val merged = HybridSyncMath.mergeDailyBreakdownJson(
                            existingJson = prevCvu?.dailyBreakdownJson.orEmpty(),
                            dateKey = date,
                            bytesUsed = b,
                            secondsUsed = s,
                            downloadBytes = b,
                            uploadBytes = 0L
                        )
                        syncDao.upsertCustomerVoucherUsage(
                            CustomerVoucherUsageEntity(
                                id = cvKey,
                                uid = uid,
                                customerName = fullName,
                                voucherCode = cleanVc,
                                maskedCode = prevCvu?.maskedCode?.ifBlank { null } ?: HybridSyncMath.maskUsedVoucherCode(cleanVc),
                                packageName = prevCvu?.packageName?.ifBlank { null } ?: "ترحيل سحابي",
                                speedProfile = prevCvu?.speedProfile?.ifBlank { null } ?: "—",
                                status = prevCvu?.status ?: UsedVoucherStatus.ENDED.name,
                                bytesUsed = merged.bytesUsed,
                                downloadBytes = merged.downloadBytes,
                                uploadBytes = merged.uploadBytes,
                                secondsUsed = merged.secondsUsed,
                                remainBytes = rb,
                                sessionsCount = maxOf(prevCvu?.sessionsCount ?: 1, 1),
                                firstLoginAtMillis = prevCvu?.firstLoginAtMillis?.takeIf { it > 0L } ?: now,
                                lastUsedAtMillis = maxOf(prevCvu?.lastUsedAtMillis ?: 0L, now),
                                dailyBreakdownJson = merged.json
                            )
                        )
                    }

                    syncDao.upsertLocalCustomer(
                        LocalCustomerEntity(
                            uid = uid,
                            fullName = u.getString("full_name").orEmpty(),
                            email = u.getString("email").orEmpty(),
                            phone = u.getString("phone").orEmpty(),
                            avatarData = u.getString("avatar_data").orEmpty(),
                            role = u.getString("role") ?: "user",
                            isDeleted = u.getBoolean("is_deleted") ?: false,
                            remainingAttempts = (u.getLong("remaining_game_attempts") ?: 3L).toInt(),
                            totalAttempts = maxOf(3, (u.getLong("remaining_game_attempts") ?: 3L).toInt()),
                            activeVoucher = lastVoucher,
                            bytesUsedTotal = totalBytes,
                            remainBytesTotal = lastRemain,
                            usedVouchersCount = vSnap.size(),
                            createdAtMillis = u.getTimestamp("created_at")?.toDate()?.time ?: now,
                            lastSyncedAtMillis = now,
                            syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                        )
                    )
                }.onFailure { err ->
                    errors += "User ${u.id}: ${err.message}"
                }
            }

            runCatching { hybridSyncRepository.pullRemoteWinnerTombstones() }

            var skippedTombstonedWinners = 0
            val winnersSnap = firestore.collection("game_winners").get(Source.SERVER).await()
            for (w in winnersSnap.documents) {
                runCatching {
                    if (syncDao.getWinnerTombstone(w.id) != null) {
                        skippedTombstonedWinners++
                        return@runCatching
                    }
                    val freeVoucher = w.getString("free_voucher").orEmpty()
                    syncDao.upsertWheelWinner(
                        WheelWinnerEntity(
                            id = w.id,
                            uid = w.getString("uid").orEmpty(),
                            userName = w.getString("user_name").orEmpty(),
                            userPhone = w.getString("user_phone").orEmpty(),
                            sourceVoucher = w.getString("source_voucher").orEmpty(),
                            sourceProfile = w.getString("source_profile").orEmpty(),
                            prizeCodeMasked = HybridSyncMath.maskUsedVoucherCode(freeVoucher),
                            prizeProfile = w.getString("source_profile").orEmpty(),
                            gameTypeRaw = w.getString("game_type") ?: "WHEEL",
                            wonAtMillis = w.getTimestamp("won_at")?.toDate()?.time ?: now,
                            deliveryStatus = "DELIVERED"
                        )
                    )
                }.onFailure { err ->
                    errors += "Winner ${w.id}: ${err.message}"
                }
            }

            val chatsSnap = firestore.collection("chats").get(Source.SERVER).await()
            for (c in chatsSnap.documents) {
                runCatching {
                    val uid = c.getString("uid") ?: c.id
                    val mSnap = firestore.collection("chats").document(c.id).collection("messages").get(Source.SERVER).await()
                    var lastMsg = c.getString("last_message").orEmpty()
                    var lastTs = c.getTimestamp("updated_at")?.toDate()?.time ?: now
                    for (m in mSnap.documents) {
                        val text = m.getString("text").orEmpty()
                        val ts = m.getTimestamp("timestamp")?.toDate()?.time ?: now
                        lastMsg = text
                        lastTs = maxOf(lastTs, ts)
                        syncDao.upsertSupportMessage(
                            LocalSupportMessageEntity(
                                id = m.id,
                                threadUid = uid,
                                senderId = m.getString("sender_id") ?: uid,
                                isAdmin = m.getBoolean("is_admin") ?: false,
                                text = text,
                                timestampMillis = ts,
                                deliveryStatus = "DELIVERED",
                                syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                            )
                        )
                    }
                    syncDao.upsertSupportThread(
                        LocalSupportThreadEntity(
                            uid = uid,
                            userName = c.getString("user_name") ?: "مشترك نيترو",
                            userPhone = c.getString("user_phone").orEmpty(),
                            lastMessage = lastMsg,
                            lastMessageAtMillis = lastTs,
                            unreadByAdmin = (c.getLong("unread_by_admin") ?: 0L).toInt()
                        )
                    )
                }.onFailure { err ->
                    errors += "Chat ${c.id}: ${err.message}"
                }
            }

            val postLocalCounts = LegacyMigrationCounts(
                users = syncDao.getLocalCustomers().size,
                dailyUsage = dailyUsageDao.countUsage(),
                vouchers = syncDao.getUsedVouchers().size,
                gameWinners = syncDao.getWheelWinners().size,
                chatThreads = syncDao.getSupportThreads().size,
                chatMessages = syncDao.countSupportMessages()
            )
            val adjustedPreCounts = preCounts.copy(
                gameWinners = maxOf(0, preCounts.gameWinners - skippedTombstonedWinners)
            )
            val check = HybridSyncMath.verifyLegacyMigrationIntegrity(adjustedPreCounts, postLocalCounts)
            val sizeAfter = measureRealDatabaseSize()

            syncDao.insertDbOpLog(
                DbOperationLogEntity(
                    id = "op_mig_$now",
                    operationType = "legacy_migration",
                    reason = "ترحيل البيانات التاريخية من Firestore إلى قاعدة المدير المحلية",
                    sizeBeforeBytes = sizeBefore.totalBytes,
                    sizeAfterBytes = sizeAfter.totalBytes,
                    freedBytes = 0L,
                    deletedRecordsCount = 0,
                    details = "تم فحص وترحيل ${adjustedPreCounts.users} عميل و${adjustedPreCounts.dailyUsage} يوم و${adjustedPreCounts.gameWinners} فائز (استبعاد $skippedTombstonedWinners محذوفاً) و${adjustedPreCounts.chatMessages} رسالة (لم يتم الحذف التلقائي من السحابة).",
                    timestampMillis = now
                )
            )

            LegacyMigrationSummary(
                executedAtMillis = now,
                preCounts = adjustedPreCounts,
                postLocalCounts = postLocalCounts,
                matched = check.matched && errors.isEmpty(),
                errors = errors + check.mismatches,
                legacyCleanupExecuted = false
            )
        }

    /**
     * Separate post-verification cleanup step: deletes ONLY legacy operational subcollections/docs,
     * strictly keeping `/users` and `/admins` intact for Firebase Auth.
     */
    suspend fun cleanupVerifiedLegacyFirestoreCollections(): Result<Int> =
        withContext(Dispatchers.IO) {
            return@withContext try {
                var deleted = 0
                val usersSnap = firestore.collection("users").get(Source.SERVER).await()
                for (u in usersSnap.documents) {
                    val dSnap = firestore.collection("users").document(u.id).collection("daily_usage").get(Source.SERVER).await()
                    val vSnap = firestore.collection("users").document(u.id).collection("vouchers").get(Source.SERVER).await()
                    dSnap.documents.forEach { d ->
                        firestore.collection("users").document(u.id).collection("daily_usage").document(d.id).delete().await()
                        deleted++
                    }
                    vSnap.documents.forEach { v ->
                        firestore.collection("users").document(u.id).collection("vouchers").document(v.id).delete().await()
                        deleted++
                    }
                }
                firestore.collection("game_winners").get(Source.SERVER).await().documents.forEach { w ->
                    firestore.collection("game_winners").document(w.id).delete().await()
                    deleted++
                }
                val chatsSnap = firestore.collection("chats").get(Source.SERVER).await()
                for (c in chatsSnap.documents) {
                    val mSnap = firestore.collection("chats").document(c.id).collection("messages").get(Source.SERVER).await()
                    mSnap.documents.forEach { m ->
                        firestore.collection("chats").document(c.id).collection("messages").document(m.id).delete().await()
                        deleted++
                    }
                    firestore.collection("chats").document(c.id).delete().await()
                    deleted++
                }
                val size = measureRealDatabaseSize()
                val now = System.currentTimeMillis()
                syncDao.insertDbOpLog(
                    DbOperationLogEntity(
                        id = "op_leg_clean_$now",
                        operationType = "delete_data",
                        reason = "تنظيف البيانات التاريخية من Firestore بعد تأكيد الترحيل",
                        sizeBeforeBytes = size.totalBytes,
                        sizeAfterBytes = size.totalBytes,
                        freedBytes = 0L,
                        deletedRecordsCount = deleted,
                        details = "تم حذف $deleted مستند تشغيلي قديم مع الإبقاء على وثائق المصادقة.",
                        timestampMillis = now
                    )
                )
                Result.success(deleted)
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
}
