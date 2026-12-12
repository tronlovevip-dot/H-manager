package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Chat
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.RestoreFromTrash
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Upload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.AdminCustomerFilter
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.text.SimpleDateFormat
import java.util.Date

@Composable
internal fun AdminUsersTab(
    state: AdminDashboardUiState,
    dateFmt: SimpleDateFormat,
    onSearchChange: (String) -> Unit,
    onSelectFilter: (AdminCustomerFilter) -> Unit,
    onSyncNow: () -> Unit,
    onExportBundle: () -> Unit,
    onOpenImportDialog: () -> Unit,
    onAdjustAttempts: (UserProfile, Int) -> Unit,
    onToggleSoftDelete: (UserProfile) -> Unit,
    onPermanentDelete: (UserProfile) -> Unit,
    onMessageCustomer: (UserProfile) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val localMap = remember(state.localCustomers) {
        state.localCustomers.associateBy { it.uid }
    }
    var vouchersModalUser by remember { mutableStateOf<UserProfile?>(null) }
    var pendingPermanentDeleteUser by remember { mutableStateOf<UserProfile?>(null) }
    val nowMs = remember(state.users, state.customerFilter) { System.currentTimeMillis() }
    val sevenDaysMs = 7L * 86_400_000L
    val q = state.searchQuery.trim().lowercase()

    val filtered = remember(state.users, localMap, state.customerFilter, q, nowMs) {
        state.users.filter { u ->
            val localRec = localMap[u.uid]
            val filterMatch = when (state.customerFilter) {
                AdminCustomerFilter.ALL -> !u.isDeleted
                AdminCustomerFilter.NEW -> !u.isDeleted && (nowMs - u.createdAtMillis <= sevenDaysMs)
                AdminCustomerFilter.ACTIVE -> !u.isDeleted && (
                    (localRec?.activeVoucher?.isNotBlank() == true && localRec.activeVoucher != "—") ||
                        (localRec?.bytesUsedTotal ?: 0L) > 0L
                    )
                AdminCustomerFilter.DISABLED -> u.isDeleted
                AdminCustomerFilter.MULTI_USE -> false
            }
            if (!filterMatch) return@filter false
            q.isEmpty() ||
                u.fullName.lowercase().contains(q) ||
                u.phone.contains(q) ||
                u.email.lowercase().contains(q) ||
                u.uid.lowercase().contains(q) ||
                (localRec?.activeVoucher?.lowercase()?.contains(q) == true)
        }
    }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Sync & Offline Transfer Actions
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.cyan.copy(alpha = 0.16f),
                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.55f)),
                modifier = Modifier
                    .weight(1f)
                    .defaultMinSize(minHeight = 40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(enabled = !state.isBusy, onClick = onSyncNow)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Rounded.Sync, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("مزامنة الآن", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Black)
                }
            }
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.emerald.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.45f)),
                modifier = Modifier
                    .defaultMinSize(minHeight = 40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = onExportBundle)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Rounded.Upload, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("تصدير حزمة", color = colors.emerald, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.gold.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                modifier = Modifier
                    .defaultMinSize(minHeight = 40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = onOpenImportDialog)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Rounded.Download, contentDescription = null, tint = colors.gold, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("استيراد", color = colors.gold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }

        // Filter Chips: الكل · الجدد · النشطون · معطّل · استخدام متعدد
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            AdminCustomerFilter.entries.forEach { f ->
                val selected = state.customerFilter == f
                val chipColor = when {
                    f == AdminCustomerFilter.MULTI_USE -> colors.gold
                    selected -> colors.cyan
                    else -> colors.textSecondary
                }
                val labelText = if (f == AdminCustomerFilter.MULTI_USE) {
                    "${f.labelAr} (${state.multiUseGroups.size})"
                } else {
                    f.labelAr
                }
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (selected) chipColor.copy(alpha = 0.20f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (selected) chipColor else colors.subCardBorder),
                    modifier = Modifier
                        .defaultMinSize(minHeight = 36.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onSelectFilter(f) }
                ) {
                    Text(
                        text = labelText,
                        color = if (selected) chipColor else colors.textSecondary,
                        fontSize = 11.sp,
                        fontWeight = if (selected) FontWeight.Black else FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                    )
                }
            }
        }

        OutlinedTextField(
            value = state.searchQuery,
            onValueChange = onSearchChange,
            placeholder = {
                Text(
                    if (state.customerFilter == AdminCustomerFilter.MULTI_USE) {
                        "بحث برقم الكرت المشترك أو اسم العميل..."
                    } else {
                        "بحث بالاسم أو الهاتف أو البريد أو الكرت..."
                    }
                )
            },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = colors.cyan,
                unfocusedBorderColor = colors.subCardBorder,
                focusedTextColor = colors.textPrimary,
                unfocusedTextColor = colors.textPrimary
            )
        )

        if (state.customerFilter == AdminCustomerFilter.MULTI_USE) {
            if (state.multiUseGroups.isEmpty()) {
                CyberGlassCard(cornerRadius = 16.dp, contentPadding = 16.dp) {
                    Text(
                        text = "لا توجد كروت مستخدمة من قِبل أكثر من عميل واحد حالياً.",
                        color = colors.textMuted,
                        fontSize = 12.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(state.multiUseGroups, key = { it.voucherCode }) { group ->
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "كرت: ${group.voucherCode}",
                                            color = colors.gold,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = "${group.packageName} • ${group.participantsCount} عملاء",
                                            color = colors.textSecondary,
                                            fontSize = 11.sp
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = HotspotLogic.formatBytes(group.totalBytesUsed),
                                            color = colors.cyan,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = HybridSyncMath.formatSecondsToArabicDuration(group.totalSecondsUsed),
                                            color = colors.textMuted,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }

                                HorizontalDivider(color = colors.subCardBorder)

                                group.participants.forEach { p ->
                                    CyberSubCard(cornerRadius = 10.dp, modifier = Modifier.fillMaxWidth()) {
                                        Column(
                                            modifier = Modifier.padding(8.dp),
                                            verticalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text(
                                                    text = p.customerName + if (p.phone.isNotBlank()) " · ${p.phone}" else "",
                                                    color = colors.textPrimary,
                                                    fontSize = 11.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.weight(1f),
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                                Text(
                                                    text = "${p.sessionsCount} جلسة",
                                                    color = colors.textMuted,
                                                    fontSize = 10.sp
                                                )
                                            }
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text(
                                                    text = "الميجا: ${HotspotLogic.formatBytes(p.bytesUsed)} (${p.bytesPercent}%)",
                                                    color = colors.emerald,
                                                    fontSize = 10.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    fontFamily = FontFamily.Monospace
                                                )
                                                Text(
                                                    text = "الوقت: ${HybridSyncMath.formatSecondsToArabicDuration(p.secondsUsed)} (${p.secondsPercent}%)",
                                                    color = colors.cyan,
                                                    fontSize = 10.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    fontFamily = FontFamily.Monospace
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(filtered, key = { it.uid }) { user ->
                    val localRec: LocalCustomerRecord? = localMap[user.uid]
                    CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = user.fullName,
                                        color = if (user.isDeleted) colors.danger else colors.textPrimary,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                    Text(
                                        text = "${user.phone} · ${user.email}",
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (localRec != null) {
                                        Text(
                                            text = "الكرت: ${localRec.activeVoucher.ifBlank { "—" }} · استهلاك: ${HotspotLogic.formatBytes(localRec.bytesUsedTotal)}",
                                            color = colors.emerald,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                    Text(
                                        text = "محاولات بطائق نيترو: ${user.remainingGameAttempts ?: localRec?.remainingAttempts ?: 0} · ${localRec?.syncStatus?.labelAr ?: "محلي"}",
                                        color = colors.cyan,
                                        fontSize = 10.5.sp
                                    )
                                }
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = colors.subCardFill,
                                        modifier = Modifier
                                            .size(34.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { onAdjustAttempts(user, -1) }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(Icons.Rounded.Remove, contentDescription = "إنقاص", tint = colors.gold, modifier = Modifier.size(16.dp))
                                        }
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = colors.subCardFill,
                                        modifier = Modifier
                                            .size(34.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { onAdjustAttempts(user, +1) }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(Icons.Rounded.Add, contentDescription = "زيادة", tint = colors.emerald, modifier = Modifier.size(16.dp))
                                        }
                                    }
                                    if (user.role != "admin") {
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = if (user.isDeleted) colors.emerald.copy(alpha = 0.16f) else colors.danger.copy(alpha = 0.16f),
                                            modifier = Modifier
                                                .size(34.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable { onToggleSoftDelete(user) }
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Icon(
                                                    imageVector = if (user.isDeleted) Icons.Rounded.RestoreFromTrash else Icons.Rounded.DeleteOutline,
                                                    contentDescription = null,
                                                    tint = if (user.isDeleted) colors.emerald else colors.danger,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            // Quick Customer Actions: مراسلة + كروته بالشبكة
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.cyan.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.42f)),
                                    modifier = Modifier
                                        .weight(1f)
                                        .defaultMinSize(minHeight = 36.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { onMessageCustomer(user) }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(Icons.Rounded.Chat, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(14.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("مراسلة العميل", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.gold.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.42f)),
                                    modifier = Modifier
                                        .weight(1f)
                                        .defaultMinSize(minHeight = 36.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { vouchersModalUser = user }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(Icons.Rounded.CreditCard, contentDescription = null, tint = colors.gold, modifier = Modifier.size(14.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("الكروت بالشبكة", color = colors.gold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                                if (user.role != "admin") {
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = colors.danger.copy(alpha = 0.14f),
                                        border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.45f)),
                                        modifier = Modifier
                                            .defaultMinSize(minHeight = 36.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .clickable { pendingPermanentDeleteUser = user }
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                            horizontalArrangement = Arrangement.Center,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(14.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("حذف نهائي", color = colors.danger, fontSize = 11.sp, fontWeight = FontWeight.Black)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val deleteTarget = pendingPermanentDeleteUser
    if (deleteTarget != null) {
        AlertDialog(
            onDismissRequest = { pendingPermanentDeleteUser = null },
            containerColor = if (colors.isDark) NitroPalette.MidnightCard else NitroPalette.LightCard,
            titleContentColor = colors.textPrimary,
            textContentColor = colors.textSecondary,
            title = {
                Text(
                    text = "تأكيد الحذف النهائي للعميل",
                    fontWeight = FontWeight.Black,
                    fontSize = 14.sp,
                    color = colors.danger
                )
            },
            text = {
                Text(
                    text = "سيتم حذف حساب «${deleteTarget.fullName}» نهائياً من السحابة وفهرس الاسم والهاتف، كما سيتم تحرير معرف جهازه ليتمكن من تسجيل حساب جديد مستقبلاً دون منعه أو تصنيفه كحساب متعدد.",
                    fontSize = 12.sp,
                    color = colors.textPrimary
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onPermanentDelete(deleteTarget)
                        pendingPermanentDeleteUser = null
                    }
                ) {
                    Text("حذف نهائي وتحرير الجهاز", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingPermanentDeleteUser = null }) {
                    Text("إلغاء", color = colors.textSecondary)
                }
            }
        )
    }

    // Modal Dialog: Customer Entered Vouchers
    val targetUser = vouchersModalUser
    if (targetUser != null) {
        val localCust = localMap[targetUser.uid] ?: LocalCustomerRecord(
            uid = targetUser.uid,
            fullName = targetUser.fullName,
            email = targetUser.email,
            phone = targetUser.phone
        )
        val vouchersList = remember(localCust, state.customerVoucherUsages) {
            HybridSyncMath.buildCustomerVouchersSummary(
                customer = localCust,
                customerVouchers = state.customerVoucherUsages
            )
        }
        AlertDialog(
            onDismissRequest = { vouchersModalUser = null },
            containerColor = if (colors.isDark) NitroPalette.MidnightCard else NitroPalette.LightCard,
            titleContentColor = colors.textPrimary,
            textContentColor = colors.textSecondary,
            title = {
                Text(
                    text = "كروت العميل: ${targetUser.fullName}",
                    fontWeight = FontWeight.Black,
                    fontSize = 14.sp
                )
            },
            text = {
                if (vouchersList.isEmpty()) {
                    Text(
                        text = "لم يُسجل لهذا العميل أي كروت مستخدمة حتى الآن.",
                        color = colors.textMuted,
                        fontSize = 12.sp
                    )
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 340.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        vouchersList.forEach { v ->
                            val stColor = when (v.status) {
                                UsedVoucherStatus.ACTIVE -> colors.emerald
                                UsedVoucherStatus.EXHAUSTED -> colors.danger
                                UsedVoucherStatus.ENDED -> colors.textMuted
                            }
                            val stLabel = when (v.status) {
                                UsedVoucherStatus.ACTIVE -> "نشط"
                                UsedVoucherStatus.EXHAUSTED -> "منتهي"
                                UsedVoucherStatus.ENDED -> "متوقف"
                            }
                            CyberSubCard(cornerRadius = 10.dp, modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier.padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = v.voucherCode,
                                            color = colors.gold,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = stLabel,
                                            color = stColor,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                    Text(
                                        text = "${v.packageName} · استهلاك: ${HotspotLogic.formatBytes(v.bytesUsed)} · المدة: ${HybridSyncMath.formatSecondsToArabicDuration(v.secondsUsed)}",
                                        color = colors.textSecondary,
                                        fontSize = 10.5.sp
                                    )
                                    Text(
                                        text = "المتبقي: ${HotspotLogic.formatBytes(v.remainBytes)} · الجلسات: ${v.sessionsCount}" +
                                            if (v.lastUsedAtMillis > 0L) " · ${dateFmt.format(Date(v.lastUsedAtMillis))}" else "",
                                        color = colors.cyan,
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { vouchersModalUser = null }) {
                    Text("إغلاق", fontWeight = FontWeight.Bold)
                }
            }
        )
    }
}
