package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Backup
import androidx.compose.material.icons.rounded.CleaningServices
import androidx.compose.material.icons.rounded.CloudSync
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.AdAnalyticsPeriod
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.text.SimpleDateFormat
import java.util.Date

@Composable
internal fun AdminDatabaseControlTab(
    state: AdminDashboardUiState,
    dateFmt: SimpleDateFormat,
    onRefreshMetrics: () -> Unit,
    onRefreshAdAnalytics: () -> Unit,
    onSelectAdPeriod: (AdAnalyticsPeriod) -> Unit,
    onRun25Cleanup: () -> Unit,
    onCleanupRelay: () -> Unit,
    onUpdateRelayTtl: (Int) -> Unit,
    onOpenExportBak: () -> Unit,
    onOpenRestoreBak: () -> Unit,
    onOpenResetDb: () -> Unit,
    onInspectLegacy: () -> Unit,
    onMigrateLegacy: () -> Unit,
    onOpenCleanupLegacyConfirm: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val db = state.dbSizeSummary
    val barColor = when {
        db.overLimit -> colors.danger
        db.nearLimit -> colors.gold
        else -> colors.emerald
    }

    Column(
        modifier = modifier
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // 1. 900 MB Local Room DB Gauge + WAL/SHM breakdown
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Rounded.Storage, contentDescription = null, tint = barColor)
                        Text(
                            text = "NITRO DATABASE CONTROL (حد 900 MB)",
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.cyan.copy(alpha = 0.14f),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(onClick = onRefreshMetrics)
                    ) {
                        Icon(
                            Icons.Rounded.Refresh,
                            contentDescription = "تحديث",
                            tint = colors.cyan,
                            modifier = Modifier.padding(6.dp).size(18.dp)
                        )
                    }
                }

                LinearProgressIndicator(
                    progress = { (db.percentUsed / 100f).coerceIn(0f, 1f) },
                    color = barColor,
                    trackColor = colors.subCardBorder,
                    strokeCap = StrokeCap.Round,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(10.dp)
                )

                Text(
                    text = "الحجم الفعلي: ${HotspotLogic.formatBytes(db.totalBytes)} / 900 MB (${db.percentUsed}%)",
                    color = barColor,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black,
                    fontFamily = FontFamily.Monospace
                )
                Text(
                    text = "DB: ${HotspotLogic.formatBytes(db.dbFileBytes)} • WAL: ${HotspotLogic.formatBytes(db.walFileBytes)} • SHM: ${HotspotLogic.formatBytes(db.shmFileBytes)}",
                    color = colors.textMuted,
                    fontSize = 10.5.sp,
                    fontFamily = FontFamily.Monospace
                )

                if (db.tableRowCounts.isNotEmpty()) {
                    Text(
                        text = db.tableRowCounts.entries.joinToString(" • ") { "${it.key}:${it.value}" },
                        color = colors.textSecondary,
                        fontSize = 10.sp
                    )
                }

                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.gold.copy(alpha = 0.16f),
                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.55f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = 42.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(enabled = !state.isBusy, onClick = onRun25Cleanup)
                ) {
                    Row(
                        modifier = Modifier.padding(10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.CleaningServices, contentDescription = null, tint = colors.gold, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "تنظيف أقدم 25% من السجلات التاريخية (مع تلخيص الأرقام)",
                            color = colors.gold,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
            }
        }

        // 2. Firestore Ephemeral Relay Monitor + TTL + Cleanup
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(Icons.Rounded.CloudSync, contentDescription = null, tint = colors.cyan)
                    Text("مراقبة الوسيط المؤقت (Firestore Relay)", color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Black)
                }
                Text(
                    text = "وثائق الوسيط: ${state.relaySummary.docCount} • الحجم: ${HotspotLogic.formatBytes(state.relaySummary.estimatedBytes)} • معلق: ${state.relaySummary.pendingCount} • مؤكد: ${state.relaySummary.ackedCount} • منتهي: ${state.relaySummary.expiredCount}",
                    color = colors.textSecondary,
                    fontSize = 11.sp
                )
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(12, 24, 48, 72).forEach { hrs ->
                        val active = state.relaySummary.ttlHours == hrs
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (active) colors.cyan else colors.subCardBorder),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onUpdateRelayTtl(hrs) }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 7.dp)) {
                                Text("TTL ${hrs}h", color = if (active) colors.cyan else colors.textMuted, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.cyan.copy(alpha = 0.16f),
                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.50f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = 40.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(enabled = !state.isBusy, onClick = onCleanupRelay)
                ) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                        Text("تنظيف طابور الوسيط (حذف المؤكد والمنتهي)", color = colors.cyan, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                    }
                }
            }
        }

        // 3. Encrypted Backup & Guarded Reset
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("النسخ الاحتياطي المشفر (.nitrobak) والتصفير", color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.emerald.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.50f)),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(onClick = onOpenExportBak)
                    ) {
                        Row(
                            modifier = Modifier.padding(8.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Rounded.Backup, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("تصدير .nitrobak", color = colors.emerald, fontSize = 11.sp, fontWeight = FontWeight.Black)
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.cyan.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.50f)),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(onClick = onOpenRestoreBak)
                    ) {
                        Row(
                            modifier = Modifier.padding(8.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Rounded.Restore, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("استعادة نسخة", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Black)
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.danger.copy(alpha = 0.14f),
                    border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.55f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = 42.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(onClick = onOpenResetDb)
                ) {
                    Row(
                        modifier = Modifier.padding(8.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.DeleteForever, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("تصفير قاعدة البيانات الرئيسية (RESET NITRO DATABASE)", color = colors.danger, fontSize = 11.sp, fontWeight = FontWeight.Black)
                    }
                }
            }
        }

        // 4. 1-Time Safe Legacy Migration + Separate Confirmed Cleanup
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("الترحيل الآمن من السحابة القديمة إلى هاتف MT", color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.subCardFill,
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(enabled = !state.isBusy, onClick = onInspectLegacy)
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                            Text("1. فحص السحابة", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.emerald.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.55f)),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(enabled = !state.isBusy, onClick = onMigrateLegacy)
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                            Text("2. ترحيل آمن بدون حذف", color = colors.emerald, fontSize = 11.sp, fontWeight = FontWeight.Black)
                        }
                    }
                }

                state.legacyInspection?.let { insp ->
                    Text(
                        text = "نتائج الفحص: مستخدمين=${insp.users} • فائزين=${insp.gameWinners} • محادثات=${insp.chatThreads} • رسائل=${insp.chatMessages}",
                        color = colors.textSecondary,
                        fontSize = 10.5.sp
                    )
                }

                state.legacyMigrationSummary?.let { sum ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (sum.matched) colors.emerald.copy(alpha = 0.12f) else colors.danger.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, if (sum.matched) colors.emerald else colors.danger),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (sum.matched) "تقرير الترحيل: تطابق كامل (100%)" else "تقرير الترحيل: توجد فروقات",
                                color = if (sum.matched) colors.emerald else colors.danger,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "محلياً: عملاء=${sum.postLocalCounts.users} • فائزون=${sum.postLocalCounts.gameWinners} • محادثات=${sum.postLocalCounts.chatThreads} • رسائل=${sum.postLocalCounts.chatMessages}",
                                color = colors.textSecondary,
                                fontSize = 10.sp
                            )
                            if (sum.matched && !sum.legacyCleanupExecuted) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.danger.copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.55f)),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable(onClick = onOpenCleanupLegacyConfirm)
                                ) {
                                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                                        Text(
                                            text = "3. تنظيف السجلات القديمة بعد التحقق",
                                            color = colors.danger,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 4B. Ad Data Consumption & Analytics Dashboard
        AdminAdDataUsageSection(
            state = state,
            dateFmt = dateFmt,
            onRefresh = onRefreshAdAnalytics,
            onSelectPeriod = onSelectAdPeriod
        )

        // 5. Recent Size History & Operation Logs
        if (state.dbOpsLogs.isNotEmpty() || state.dbSizeHistory.isNotEmpty()) {
            CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("سجل عمليات القاعدة والحجم الأخير", color = colors.textPrimary, fontSize = 12.5.sp, fontWeight = FontWeight.Black)
                    if (state.dbSizeHistory.isNotEmpty()) {
                        val last = state.dbSizeHistory.last()
                        Text(
                            text = "آخر قياس مسجل: ${HotspotLogic.formatBytes(last.totalBytes)} (${dateFmt.format(Date(last.recordedAtMillis))})",
                            color = colors.cyan,
                            fontSize = 10.5.sp
                        )
                    }
                    state.dbOpsLogs.take(6).forEach { log ->
                        Text(
                            text = "• ${log.operationType} | ${log.reason} | محرر=${HotspotLogic.formatBytes(log.freedBytes)} | ${dateFmt.format(Date(log.timestampMillis))}",
                            color = colors.textMuted,
                            fontSize = 10.sp
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}
