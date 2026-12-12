package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.PrizeDeleteSummary
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.WelcomeGiftAndDeviceGuardMath
import com.nitro.hotspot.viewmodel.AdminDashboardUiState

@Composable
internal fun AdminPrizesTab(
    state: AdminDashboardUiState,
    onOpenAddPrize: () -> Unit,
    onTogglePrizeStatus: (PrizeVoucherRecord) -> Unit,
    onDeletePrizes: (List<String>) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    var selectedIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var pendingDeleteSummary by remember { mutableStateOf<PrizeDeleteSummary?>(null) }
    var categoryFilter by remember { mutableStateOf("ALL") }

    val poolCounts = remember(state.prizeVouchers) {
        WelcomeGiftAndDeviceGuardMath.countByCategory(state.prizeVouchers)
    }
    val visiblePrizes = remember(state.prizeVouchers, categoryFilter) {
        if (categoryFilter == "ALL") {
            state.prizeVouchers
        } else {
            state.prizeVouchers.filter {
                WelcomeGiftAndDeviceGuardMath.normalizePrizeCategory(it.prizeCategory) == categoryFilter
            }
        }
    }
    val allIds = remember(visiblePrizes) { visiblePrizes.map { it.id } }
    val allSelected = allIds.isNotEmpty() && allIds.all { it in selectedIds }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = colors.emerald.copy(alpha = 0.16f),
            border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.55f)),
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 44.dp)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClick = onOpenAddPrize)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Rounded.CardGiftcard, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "تغذية مخزون كروت الجوائز (مشفّر AES-GCM)",
                    color = colors.emerald,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black
                )
            }
        }

        // Dual Prize Pool Filter Switcher
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            val tabs = listOf(
                Triple("ALL", "الكل (${poolCounts.total})", colors.textSecondary),
                Triple(
                    WelcomeGiftAndDeviceGuardMath.CATEGORY_GAME_PRIZE,
                    "جوائز اللعبة (${poolCounts.gameAvailable})",
                    colors.cyan
                ),
                Triple(
                    WelcomeGiftAndDeviceGuardMath.CATEGORY_NEW_USER_WELCOME,
                    "المستخدمين الجدد (${poolCounts.welcomeAvailable})",
                    colors.emerald
                )
            )
            tabs.forEach { (id, label, accent) ->
                val isSelectedTab = categoryFilter == id
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (isSelectedTab) accent.copy(alpha = 0.18f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (isSelectedTab) accent else colors.subCardBorder),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 36.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { categoryFilter = id }
                ) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 6.dp, vertical = 6.dp)) {
                        Text(
                            text = label,
                            color = if (isSelectedTab) accent else colors.textSecondary,
                            fontSize = 10.sp,
                            fontWeight = if (isSelectedTab) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1
                        )
                    }
                }
            }
        }

        if (visiblePrizes.isNotEmpty()) {
            CyberGlassCard(cornerRadius = 14.dp, contentPadding = 10.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = colors.subCardFill,
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.4f)),
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    selectedIds = if (allSelected) emptySet() else allIds.toSet()
                                }
                        ) {
                            Text(
                                text = if (allSelected) "إلغاء الكل" else "تحديد الكل",
                                color = colors.cyan,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                        Text(
                            text = "المحدد: ${selectedIds.size}",
                            color = colors.textMuted,
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }

                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (selectedIds.isNotEmpty()) colors.danger else colors.danger.copy(alpha = 0.25f),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(enabled = selectedIds.isNotEmpty()) {
                                pendingDeleteSummary = HybridSyncMath.summarizePrizeDeletionTargets(
                                    prizes = state.prizeVouchers,
                                    targetIds = selectedIds
                                )
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = "حذف المحدد (${selectedIds.size})",
                                color = Color.White,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }
                }
            }
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(visiblePrizes, key = { it.id }) { prize ->
                val statusColor = when (prize.status) {
                    "AVAILABLE" -> colors.emerald
                    "ASSIGNED", "DELIVERED" -> colors.cyan
                    else -> colors.danger
                }
                val isWelcomePool = WelcomeGiftAndDeviceGuardMath.normalizePrizeCategory(prize.prizeCategory) ==
                    WelcomeGiftAndDeviceGuardMath.CATEGORY_NEW_USER_WELCOME
                val poolLabel = WelcomeGiftAndDeviceGuardMath.prizeCategoryArabicLabel(prize.prizeCategory)
                val isSelected = prize.id in selectedIds
                CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(
                            checked = isSelected,
                            onCheckedChange = { checked ->
                                selectedIds = if (checked) selectedIds + prize.id else selectedIds - prize.id
                            },
                            colors = CheckboxDefaults.colors(
                                checkedColor = colors.danger,
                                uncheckedColor = colors.textMuted
                            )
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = "${prize.maskedCode} (${prize.speedProfile})",
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace
                            )
                            Text(
                                text = "$poolLabel · الحالة: ${prize.status}" +
                                    (prize.assignedToName?.let { " · المستلم: $it" } ?: ""),
                                color = if (isWelcomePool) colors.emerald else statusColor,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                            if (prize.notes.isNotBlank()) {
                                Text(text = prize.notes, color = colors.textMuted, fontSize = 10.5.sp)
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = statusColor.copy(alpha = 0.16f),
                                modifier = Modifier
                                    .defaultMinSize(minHeight = 34.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { onTogglePrizeStatus(prize) }
                            ) {
                                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 8.dp)) {
                                    Text("تبديل", color = statusColor, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = colors.danger.copy(alpha = 0.16f),
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        pendingDeleteSummary = HybridSyncMath.summarizePrizeDeletionTargets(
                                            prizes = state.prizeVouchers,
                                            targetIds = listOf(prize.id)
                                        )
                                    }
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.DeleteOutline, contentDescription = "حذف", tint = colors.danger, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val deleteSummary = pendingDeleteSummary
    if (deleteSummary != null && deleteSummary.total > 0) {
        AlertDialog(
            onDismissRequest = { pendingDeleteSummary = null },
            containerColor = if (colors.isDark) NitroPalette.MidnightCard else NitroPalette.LightCard,
            titleContentColor = colors.textPrimary,
            textContentColor = colors.textSecondary,
            title = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = colors.danger)
                    Text("تأكيد حذف أكواد الجوائز", fontWeight = FontWeight.Black, fontSize = 14.sp)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "سيتم حذف ${deleteSummary.total} كرت جائزة من المخزون نهائياً (${deleteSummary.availableOrDisabled} غير مصروفة، ${deleteSummary.distributed} مصروفة).",
                        fontSize = 12.sp,
                        color = colors.textPrimary
                    )
                    if (deleteSummary.distributed > 0) {
                        Text(
                            text = "تنبيه: توجد ${deleteSummary.distributed} كروت مصروفة لفائزين؛ سيتم حذفها من المخزون مع بقاء سجل الفائزين محفوظاً.",
                            fontSize = 11.sp,
                            color = colors.gold
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeletePrizes(deleteSummary.ids)
                        selectedIds = selectedIds - deleteSummary.ids.toSet()
                        pendingDeleteSummary = null
                    }
                ) {
                    Text("تأكيد الحذف", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteSummary = null }) {
                    Text("إلغاء", color = colors.textSecondary)
                }
            }
        )
    }
}
