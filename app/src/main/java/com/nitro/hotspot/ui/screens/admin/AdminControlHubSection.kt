package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AdminControlHubMetrics
import com.nitro.hotspot.utils.AdminPrioritySeverity
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.PredictiveIntelligenceMath
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.util.Locale

@Composable
internal fun AdminKpiStrip(state: AdminDashboardUiState) {
    val colors = LocalNitroColors.current
    val dbMb = String.format(Locale.US, "%.2f", state.dbSizeSummary.totalBytes / (1024f * 1024f))
    val unreadCount = state.chatThreads.sumOf { it.unreadByAdmin.toInt() }
    val availablePrizes = state.prizeVouchers.count { it.status == "AVAILABLE" }

    val kpis = listOf(
        Triple("العملاء", "${state.localCustomers.size.coerceAtLeast(state.users.size)}", colors.cyan),
        Triple("المحذوفون", "${state.tombstones.size}", colors.danger),
        Triple("الفائزون", "${state.winners.size}", colors.gold),
        Triple("جوائز متاحة", "$availablePrizes", colors.emerald),
        Triple("الدعم/غير مقروء", "${state.chatThreads.size}/$unreadCount", colors.cyan),
        Triple("معلق بالوسيط", "${state.relaySummary.pendingCount}", colors.gold),
        Triple("حجم القاعدة", "$dbMb MB", if (state.dbSizeSummary.nearLimit) colors.danger else colors.emerald)
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        kpis.forEach { (title, value, tint) ->
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.subCardFill,
                border = BorderStroke(1.dp, tint.copy(alpha = 0.40f))
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = value,
                        color = tint,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = title,
                        color = colors.textMuted,
                        fontSize = 9.5.sp,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

internal fun adminControlSectionIcon(tab: AdminDashboardTab): ImageVector = when (tab) {
    AdminDashboardTab.NOTIFICATIONS -> Icons.Rounded.NotificationsActive
    AdminDashboardTab.USERS -> Icons.Rounded.Group
    AdminDashboardTab.WINNERS -> Icons.Rounded.EmojiEvents
    AdminDashboardTab.WHEEL_CONTROL -> Icons.Rounded.Tune
    AdminDashboardTab.PRIZES -> Icons.Rounded.CardGiftcard
    AdminDashboardTab.INBOX -> Icons.Rounded.Forum
    AdminDashboardTab.ADS -> Icons.Rounded.Campaign
    AdminDashboardTab.DROPDOWN_CONTENT -> Icons.Rounded.Layers
    AdminDashboardTab.DATABASE -> Icons.Rounded.Storage
    AdminDashboardTab.TOP_CONSUMERS -> Icons.Rounded.WorkspacePremium
}

@Composable
internal fun AdminControlHubGrid(
    state: AdminDashboardUiState,
    onSelectTab: (AdminDashboardTab) -> Unit,
    onTogglePinTab: (AdminDashboardTab) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val isRtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val unreadCount = state.chatThreads.sumOf { it.unreadByAdmin.toInt() }
    val availablePrizes = state.prizeVouchers.count { it.status == "AVAILABLE" }
    val activeTiers = state.wheelGovernance.cardTierRules.count { it.enabled }
    val dropdownItemsCount = remember(state.portalConfig) {
        DropdownContentMath.countTotalItems(state.portalConfig)
    }
    val unreadNotifications = remember(state.notificationLog) {
        AdminSectionAlertsMath.countUnreadLog(state.notificationLog)
    }
    val metrics = remember(
        state.localCustomers.size,
        state.users.size,
        state.winners.size,
        activeTiers,
        availablePrizes,
        unreadCount,
        state.ads.size,
        dropdownItemsCount,
        state.relaySummary.pendingCount,
        state.weeklyTopConsumerArchives.size,
        unreadNotifications,
        state.notificationLog.size
    ) {
        AdminControlHubMetrics(
            customersCount = state.localCustomers.size.coerceAtLeast(state.users.size),
            winnersCount = state.winners.size,
            activeTiersCount = activeTiers,
            availablePrizesCount = availablePrizes,
            unreadThreadsCount = unreadCount,
            totalAdsCount = state.ads.size,
            dropdownItemsCount = dropdownItemsCount,
            pendingSyncCount = state.relaySummary.pendingCount,
            weeklyArchivedWeeksCount = state.weeklyTopConsumerArchives.size,
            unreadNotificationsCount = unreadNotifications,
            totalNotificationsCount = state.notificationLog.size
        )
    }

    val pairedRows = remember { AdminControlHubMath.orderedSections.chunked(2) }
    val priorityAlerts = remember(metrics, state.prizeVouchers) {
        PredictiveIntelligenceMath.computeAdminPriorityAlerts(
            metrics = metrics,
            prizes = state.prizeVouchers
        )
    }

    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (priorityAlerts.isNotEmpty()) {
            item(key = "admin_priority_alerts") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    priorityAlerts.forEach { alert ->
                        val alertAccent = when (alert.severity) {
                            AdminPrioritySeverity.CRITICAL -> colors.danger
                            AdminPrioritySeverity.WARNING -> colors.gold
                            AdminPrioritySeverity.INFO -> colors.cyan
                        }
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = alertAccent.copy(alpha = 0.11f),
                            border = BorderStroke(1.dp, alertAccent.copy(alpha = 0.42f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .clickable { onSelectTab(alert.targetTab) }
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 9.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.WarningAmber,
                                    contentDescription = null,
                                    tint = alertAccent,
                                    modifier = Modifier.size(18.dp)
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
                                        fontSize = 10.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = alertAccent.copy(alpha = 0.20f)
                                ) {
                                    Text(
                                        text = alert.badgeText,
                                        color = alertAccent,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace,
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "لوحة التحكم والأقسام",
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        text = "اضغط النجمة لتثبيت حتى ${AdminControlHubMath.MAX_PINNED_SECTIONS} اختصارات بالقائمة السفلية",
                        color = colors.textMuted,
                        fontSize = 10.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "★ ${state.pinnedTabs.size}/${AdminControlHubMath.MAX_PINNED_SECTIONS}",
                        color = colors.gold,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = "·",
                        color = colors.textMuted,
                        fontSize = 11.sp
                    )
                    Text(
                        text = "${AdminControlHubMath.orderedSections.size} أقسام",
                        color = colors.cyan,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }

        items(pairedRows, key = { row -> row.joinToString("_") { it.tab.name } }) { pair ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Max),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                pair.forEach { meta ->
                    val accent = when (meta.tab) {
                        AdminDashboardTab.NOTIFICATIONS -> colors.danger
                        AdminDashboardTab.USERS -> colors.cyan
                        AdminDashboardTab.WINNERS -> colors.gold
                        AdminDashboardTab.WHEEL_CONTROL -> NitroPalette.VioletShield
                        AdminDashboardTab.PRIZES -> colors.emerald
                        AdminDashboardTab.INBOX -> colors.cyan
                        AdminDashboardTab.ADS -> NitroPalette.PinkUpload
                        AdminDashboardTab.DROPDOWN_CONTENT -> colors.danger
                        AdminDashboardTab.DATABASE -> colors.gold
                        AdminDashboardTab.TOP_CONSUMERS -> colors.gold
                    }
                    val metricText = AdminControlHubMath.metricLabel(meta.tab, metrics)
                    val isPinned = meta.tab in state.pinnedTabs
                    val rawUnseen = when (meta.tab) {
                        AdminDashboardTab.INBOX -> maxOf(unreadCount, state.sectionUnseenCounts[AdminDashboardTab.INBOX] ?: 0)
                        AdminDashboardTab.NOTIFICATIONS -> maxOf(unreadNotifications, state.sectionUnseenCounts[AdminDashboardTab.NOTIFICATIONS] ?: 0)
                        else -> (state.sectionUnseenCounts[meta.tab] ?: 0).coerceAtLeast(0)
                    }

                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .padding(top = 8.dp)
                    ) {
                        CyberGlassCard(
                            modifier = Modifier
                                .fillMaxSize()
                                .clickable { onSelectTab(meta.tab) },
                            cornerRadius = 18.dp,
                            borderColor = if (isPinned) colors.gold.copy(alpha = 0.55f) else accent.copy(alpha = 0.25f),
                            contentPadding = 12.dp
                        ) {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                verticalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.Start,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = accent.copy(alpha = 0.14f),
                                            border = BorderStroke(1.dp, accent.copy(alpha = 0.40f)),
                                            modifier = Modifier.size(38.dp)
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Icon(
                                                    imageVector = adminControlSectionIcon(meta.tab),
                                                    contentDescription = meta.title,
                                                    tint = accent,
                                                    modifier = Modifier.size(19.dp)
                                                )
                                            }
                                        }
                                    }

                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = meta.title,
                                            color = colors.textPrimary,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Black,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = meta.subtitle,
                                            color = colors.textMuted,
                                            fontSize = 10.sp,
                                            lineHeight = 14.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }

                                Column(
                                    modifier = Modifier.padding(top = 8.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    HorizontalDivider(color = colors.divider)
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = metricText,
                                            color = accent,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Black,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Icon(
                                            imageVector = if (isRtl) Icons.Rounded.ChevronLeft else Icons.Rounded.ChevronRight,
                                            contentDescription = null,
                                            tint = colors.textMuted,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }

                        // Sibling clickable Favorite Star toggle in top-end corner
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (isPinned) colors.gold.copy(alpha = 0.22f) else if (colors.isDark) Color.White.copy(alpha = 0.05f) else Color(0xFFF1F5F9),
                            border = BorderStroke(
                                1.dp,
                                if (isPinned) colors.gold.copy(alpha = 0.55f) else colors.divider
                            ),
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(6.dp)
                                .size(38.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onTogglePinTab(meta.tab) }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = if (isPinned) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                                    contentDescription = if (isPinned) "إزالة من المفضلة" else "تثبيت بالقائمة السفلية",
                                    tint = if (isPinned) colors.gold else colors.textMuted,
                                    modifier = Modifier.size(17.dp)
                                )
                            }
                        }

                        // Elevated numeric unseen counter badge above top-start corner
                        if (rawUnseen > 0) {
                            Surface(
                                shape = CircleShape,
                                color = colors.danger,
                                border = BorderStroke(1.5.dp, if (colors.isDark) Color(0xFF0A101E) else Color.White),
                                shadowElevation = 4.dp,
                                modifier = Modifier
                                    .align(Alignment.TopStart)
                                    .offset(x = (-4).dp, y = (-8).dp)
                            ) {
                                Text(
                                    text = if (rawUnseen > 99) "99+" else "$rawUnseen",
                                    color = Color.White,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Black,
                                    fontFamily = FontFamily.Monospace,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
                if (pair.size == 1) {
                    Spacer(modifier = Modifier.weight(1f))
                }
            }
        }
    }
}
