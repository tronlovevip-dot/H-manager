package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AdminControlHubMetrics
import com.nitro.hotspot.utils.AdminNotificationLogEntry
import com.nitro.hotspot.utils.AdminPrioritySeverity
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.PredictiveIntelligenceMath
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.text.SimpleDateFormat
import java.util.Date

private sealed interface NotificationFilterMode {
    data object All : NotificationFilterMode
    data object Unread : NotificationFilterMode
    data class ByTab(val tab: AdminDashboardTab) : NotificationFilterMode
}

@Composable
internal fun AdminNotificationsTab(
    state: AdminDashboardUiState,
    dateFmt: SimpleDateFormat,
    onOpenTab: (AdminDashboardTab) -> Unit,
    onMarkEntryRead: (String) -> Unit,
    onMarkAllRead: () -> Unit,
    onResetAll: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    var filterMode by remember { mutableStateOf<NotificationFilterMode>(NotificationFilterMode.All) }

    val entries = state.notificationLog
    val unreadCount = remember(entries) { AdminSectionAlertsMath.countUnreadLog(entries) }
    val unseenTotal = remember(state.sectionUnseenCounts) {
        AdminSectionAlertsMath.totalUnseenCount(state.sectionUnseenCounts)
    }
    val canReset = entries.isNotEmpty() || unseenTotal > 0

    val priorityAlerts = remember(
        state.localCustomers.size,
        state.users.size,
        state.winners.size,
        state.prizeVouchers,
        state.chatThreads,
        state.ads.size,
        state.relaySummary.pendingCount,
        state.portalConfig,
        state.wheelGovernance.cardTierRules
    ) {
        val unreadThreads = state.chatThreads.sumOf { it.unreadByAdmin.toInt() }
        val availablePrizes = state.prizeVouchers.count { it.status == "AVAILABLE" }
        val activeTiers = state.wheelGovernance.cardTierRules.count { it.enabled }
        val metrics = AdminControlHubMetrics(
            customersCount = state.localCustomers.size.coerceAtLeast(state.users.size),
            winnersCount = state.winners.size,
            activeTiersCount = activeTiers,
            availablePrizesCount = availablePrizes,
            unreadThreadsCount = unreadThreads,
            totalAdsCount = state.ads.size,
            dropdownItemsCount = DropdownContentMath.countTotalItems(state.portalConfig),
            pendingSyncCount = state.relaySummary.pendingCount,
            weeklyArchivedWeeksCount = state.weeklyTopConsumerArchives.size,
            unreadNotificationsCount = unreadCount,
            totalNotificationsCount = entries.size
        )
        PredictiveIntelligenceMath.computeAdminPriorityAlerts(
            metrics = metrics,
            prizes = state.prizeVouchers
        )
    }

    val presentSections = remember(entries) {
        val counts = LinkedHashMap<AdminDashboardTab, Pair<String, Int>>()
        entries.forEach { entry ->
            val current = counts[entry.tab]
            counts[entry.tab] = if (current == null) {
                entry.sectionTitle to 1
            } else {
                current.first to (current.second + 1)
            }
        }
        counts.entries.toList()
    }

    val filteredEntries = remember(entries, filterMode) {
        when (val f = filterMode) {
            NotificationFilterMode.All -> entries
            NotificationFilterMode.Unread -> entries.filter { !it.isRead }
            is NotificationFilterMode.ByTab -> entries.filter { it.tab == f.tab }
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // Header + Reset ("تصفير التنبيهات") + Filter Tabs
        item(key = "notifications_header") {
            CyberGlassCard(
                cornerRadius = 18.dp,
                borderColor = colors.divider,
                contentPadding = 14.dp
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "سجل التنبيهات والأحداث",
                                color = colors.textPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "الإجمالي: ${entries.size} · غير مقروء: $unreadCount",
                                color = if (unreadCount > 0) colors.danger else colors.textMuted,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (unreadCount > 0) {
                                Surface(
                                    shape = RoundedCornerShape(11.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.divider),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(11.dp))
                                        .clickable { onMarkAllRead() }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.DoneAll,
                                            contentDescription = "تحديد الكل كمقروء",
                                            tint = colors.cyan,
                                            modifier = Modifier.size(15.dp)
                                        )
                                        Text(
                                            text = "مقروء",
                                            color = colors.textPrimary,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                            }

                            Surface(
                                shape = RoundedCornerShape(11.dp),
                                color = if (canReset) colors.danger.copy(alpha = 0.16f) else colors.subCardFill,
                                border = BorderStroke(
                                    1.dp,
                                    if (canReset) colors.danger.copy(alpha = 0.50f) else colors.divider
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(11.dp))
                                    .clickable(enabled = canReset) {
                                        filterMode = NotificationFilterMode.All
                                        onResetAll()
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.RestartAlt,
                                        contentDescription = "تصفير التنبيهات",
                                        tint = if (canReset) colors.danger else colors.textMuted,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = "تصفير التنبيهات",
                                        color = if (canReset) colors.danger else colors.textMuted,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                }
                            }
                        }
                    }

                    if (entries.isNotEmpty()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            NotificationFilterChip(
                                label = "الكل (${entries.size})",
                                selected = filterMode == NotificationFilterMode.All,
                                accent = colors.cyan,
                                onClick = { filterMode = NotificationFilterMode.All }
                            )
                            NotificationFilterChip(
                                label = "غير مقروء ($unreadCount)",
                                selected = filterMode == NotificationFilterMode.Unread,
                                accent = colors.danger,
                                onClick = { filterMode = NotificationFilterMode.Unread }
                            )
                            presentSections.forEach { (tab, info) ->
                                NotificationFilterChip(
                                    label = "${info.first} (${info.second})",
                                    selected = filterMode == NotificationFilterMode.ByTab(tab),
                                    accent = colors.cyan,
                                    onClick = { filterMode = NotificationFilterMode.ByTab(tab) }
                                )
                            }
                        }
                    }
                }
            }
        }

        // Live Operational Priority Alerts
        if (priorityAlerts.isNotEmpty()) {
            item(key = "notifications_priority_alerts") {
                CyberGlassCard(
                    cornerRadius = 18.dp,
                    borderColor = colors.gold.copy(alpha = 0.42f),
                    contentPadding = 12.dp
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "تنبيهات تشغيلية حالية (${priorityAlerts.size})",
                            color = colors.gold,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Black
                        )
                        priorityAlerts.forEachIndexed { idx, alert ->
                            val accent = when (alert.severity) {
                                AdminPrioritySeverity.CRITICAL -> colors.danger
                                AdminPrioritySeverity.WARNING -> colors.gold
                                AdminPrioritySeverity.INFO -> colors.cyan
                            }
                            if (idx > 0) {
                                HorizontalDivider(color = colors.divider)
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable { onOpenTab(alert.targetTab) }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.WarningAmber,
                                    contentDescription = null,
                                    tint = accent,
                                    modifier = Modifier.size(17.dp)
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = alert.titleAr,
                                        color = colors.textPrimary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Black,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = alert.subtitleAr,
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    text = "فتح",
                                    color = accent,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    }
                }
            }
        }

        // Empty State or Chronological Log
        if (filteredEntries.isEmpty()) {
            item(key = "notifications_empty") {
                CyberGlassCard(
                    cornerRadius = 18.dp,
                    borderColor = colors.divider,
                    contentPadding = 24.dp
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.NotificationsOff,
                            contentDescription = null,
                            tint = colors.textMuted,
                            modifier = Modifier.size(30.dp)
                        )
                        Text(
                            text = if (entries.isEmpty()) {
                                "لا توجد تنبيهات مسجّلة حالياً"
                            } else {
                                "لا توجد تنبيهات مطابقة للتصفية الحالية"
                            },
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black,
                            textAlign = TextAlign.Center
                        )
                        Text(
                            text = if (entries.isEmpty()) {
                                "سيتم حفظ كل حدث جديد تلقائياً هنا عند تسجيل عميل، وصول رسالة دعم، تسجيل فائز، أو تحديث المخزون والإعدادات."
                            } else {
                                "اختر «الكل» لعرض جميع التنبيهات المحفوظة."
                            },
                            color = colors.textMuted,
                            fontSize = 11.sp,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }
        } else {
            items(filteredEntries, key = { it.id }) { entry ->
                AdminNotificationLogRow(
                    entry = entry,
                    formattedTime = if (entry.createdAtMillis > 0L) {
                        dateFmt.format(Date(entry.createdAtMillis))
                    } else {
                        "الآن"
                    },
                    onOpen = {
                        onMarkEntryRead(entry.id)
                        onOpenTab(entry.tab)
                    }
                )
            }
        }
    }
}

@Composable
private fun NotificationFilterChip(
    label: String,
    selected: Boolean,
    accent: Color,
    onClick: () -> Unit
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = if (selected) accent.copy(alpha = 0.18f) else colors.subCardFill,
        border = BorderStroke(
            1.dp,
            if (selected) accent.copy(alpha = 0.50f) else colors.divider
        ),
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable { onClick() }
    ) {
        Text(
            text = label,
            color = if (selected) accent else colors.textMuted,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun AdminNotificationLogRow(
    entry: AdminNotificationLogEntry,
    formattedTime: String,
    onOpen: () -> Unit
) {
    val colors = LocalNitroColors.current
    val borderColor = if (!entry.isRead) colors.cyan.copy(alpha = 0.40f) else colors.divider

    CyberGlassCard(
        cornerRadius = 16.dp,
        borderColor = borderColor,
        contentPadding = 12.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(11.dp),
                color = if (!entry.isRead) colors.cyan.copy(alpha = 0.14f) else colors.subCardFill,
                border = BorderStroke(1.dp, borderColor),
                modifier = Modifier.size(36.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = adminControlSectionIcon(entry.tab),
                        contentDescription = null,
                        tint = if (!entry.isRead) colors.cyan else colors.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = entry.headline,
                    color = colors.textPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (entry.summary.isNotBlank()) {
                    Text(
                        text = entry.summary,
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                val metaParts = buildList {
                    add(entry.sectionTitle)
                    add(formattedTime)
                    if (entry.deltaCount > 1) add("+${entry.deltaCount}")
                    if (!entry.isRead) add("جديد")
                }
                Text(
                    text = metaParts.joinToString(" · "),
                    color = if (!entry.isRead) colors.cyan else colors.textMuted,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = colors.cyan.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.42f)),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onOpen() }
            ) {
                Text(
                    text = "فتح",
                    color = colors.cyan,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Black,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                )
            }
        }
    }
}
