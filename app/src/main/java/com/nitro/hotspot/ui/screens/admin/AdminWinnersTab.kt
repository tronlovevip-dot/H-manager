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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.AdminWinnersSubTab
import com.nitro.hotspot.data.model.WheelWinnerDeliveryFilter
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.text.SimpleDateFormat
import java.util.Date

@Composable
internal fun AdminWinnersTab(
    state: AdminDashboardUiState,
    dateFmt: SimpleDateFormat,
    onSelectSubTab: (AdminWinnersSubTab) -> Unit,
    onSearchChange: (String) -> Unit,
    onFromDateChange: (String) -> Unit,
    onToDateChange: (String) -> Unit,
    onSelectStatusFilter: (WheelWinnerDeliveryFilter) -> Unit,
    onResetFilters: () -> Unit,
    onUpdateDeliveryStatus: (String, String) -> Unit,
    onDeleteWinners: (List<String>) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    var selectedDeleteIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var pendingDeleteIds by remember { mutableStateOf<List<String>?>(null) }

    val statusCounts = remember(
        state.winners,
        state.winnerSearchQuery,
        state.winnerFromDateYmd,
        state.winnerToDateYmd
    ) {
        HybridSyncMath.computeWheelWinnerStatusCounts(
            winners = state.winners,
            searchQuery = state.winnerSearchQuery,
            fromDateYmd = state.winnerFromDateYmd,
            toDateYmd = state.winnerToDateYmd
        )
    }

    val filteredWinners = remember(
        state.winners,
        state.winnerSearchQuery,
        state.winnerFromDateYmd,
        state.winnerToDateYmd,
        state.winnerStatusFilter
    ) {
        HybridSyncMath.filterWheelOnlyWinners(
            winners = state.winners,
            searchQuery = state.winnerSearchQuery,
            fromDateYmd = state.winnerFromDateYmd,
            toDateYmd = state.winnerToDateYmd,
            statusFilter = state.winnerStatusFilter
        )
    }

    val visibleIds = remember(filteredWinners) {
        filteredWinners.map { it.winner.id }
    }
    LaunchedEffect(visibleIds) {
        val reconciled = HybridSyncMath.reconcileVisibleWinnerSelection(
            selectedIds = selectedDeleteIds,
            visibleIds = visibleIds
        )
        if (reconciled != selectedDeleteIds) {
            selectedDeleteIds = reconciled
        }
    }

    val allVisibleSelected = visibleIds.isNotEmpty() && visibleIds.all { it in selectedDeleteIds }
    val selectedVisibleCount = visibleIds.count { it in selectedDeleteIds }
    val hasActiveFilters = state.winnerSearchQuery.isNotBlank() ||
        state.winnerFromDateYmd.isNotBlank() ||
        state.winnerToDateYmd.isNotBlank() ||
        state.winnerStatusFilter != WheelWinnerDeliveryFilter.ALL

    val activeScopeSummary = remember(
        state.winnerStatusFilter,
        state.winnerFromDateYmd,
        state.winnerToDateYmd,
        state.winnerSearchQuery
    ) {
        buildList {
            if (state.winnerStatusFilter != WheelWinnerDeliveryFilter.ALL) {
                add("الحالة: ${state.winnerStatusFilter.labelAr}")
            }
            if (state.winnerFromDateYmd.isNotBlank() || state.winnerToDateYmd.isNotBlank()) {
                val fromTxt = state.winnerFromDateYmd.ifBlank { "البداية" }
                val toTxt = state.winnerToDateYmd.ifBlank { "الآن" }
                add("الفترة: $fromTxt ← $toTxt")
            }
            if (state.winnerSearchQuery.isNotBlank()) {
                add("بحث: \"${state.winnerSearchQuery.trim()}\"")
            }
        }.ifEmpty { listOf("جميع فائزي بطائق نيترو والسجل السابق") }.joinToString(" · ")
    }

    val statusOptions = remember(statusCounts) {
        WheelWinnerDeliveryFilter.entries.filter {
            it != WheelWinnerDeliveryFilter.PENDING_ASSIGNMENT || statusCounts.pendingAssignment > 0
        }
    }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Sub-Tabs Switcher: قائمة الفائزون | حذف
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            AdminWinnersSubTab.entries.forEach { tab ->
                val isSelected = state.winnersSubTab == tab
                val accent = if (tab == AdminWinnersSubTab.DELETE) colors.danger else colors.cyan
                val label = when (tab) {
                    AdminWinnersSubTab.LIST -> "${tab.labelAr} (${statusCounts.all})"
                    AdminWinnersSubTab.DELETE -> if (selectedVisibleCount > 0) {
                        "${tab.labelAr} ($selectedVisibleCount)"
                    } else {
                        tab.labelAr
                    }
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (isSelected) accent.copy(alpha = 0.20f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (isSelected) accent else colors.subCardBorder),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 40.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable { onSelectSubTab(tab) }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (tab == AdminWinnersSubTab.DELETE) {
                                Icons.Rounded.DeleteOutline
                            } else {
                                Icons.Rounded.EmojiEvents
                            },
                            contentDescription = null,
                            tint = if (isSelected) accent else colors.textSecondary,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(4.dp))
                        Text(
                            text = label,
                            color = if (isSelected) accent else colors.textSecondary,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
            }
        }

        // Filter Card (Search + Date Form + Status Quick Filter Buttons with Counts right below dates)
        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = if (state.winnersSubTab == AdminWinnersSubTab.DELETE) {
                            "تنظيف وحذف سجلات الفائزين (${filteredWinners.size})"
                        } else {
                            "فائزو بطائق نيترو والسجل السابق (${filteredWinners.size})"
                        },
                        color = colors.textPrimary,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Black
                    )
                    if (hasActiveFilters) {
                        Text(
                            text = "مسح الفلاتر",
                            color = colors.cyan,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { onResetFilters() }
                                .padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }

                OutlinedTextField(
                    value = state.winnerSearchQuery,
                    onValueChange = onSearchChange,
                    placeholder = { Text("ابحث بالاسم، المعرف UID، الهاتف، أو الكود...") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.cyan,
                        unfocusedBorderColor = colors.subCardBorder,
                        focusedTextColor = colors.textPrimary,
                        unfocusedTextColor = colors.textPrimary
                    )
                )

                // Date Range Form
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    OutlinedTextField(
                        value = state.winnerFromDateYmd,
                        onValueChange = onFromDateChange,
                        label = { Text("من تاريخ", fontSize = 10.5.sp) },
                        placeholder = { Text("YYYY-MM-DD", fontSize = 10.5.sp) },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = colors.cyan,
                            unfocusedBorderColor = colors.subCardBorder,
                            focusedTextColor = colors.textPrimary,
                            unfocusedTextColor = colors.textPrimary
                        )
                    )
                    OutlinedTextField(
                        value = state.winnerToDateYmd,
                        onValueChange = onToDateChange,
                        label = { Text("إلى تاريخ", fontSize = 10.5.sp) },
                        placeholder = { Text("YYYY-MM-DD", fontSize = 10.5.sp) },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = colors.cyan,
                            unfocusedBorderColor = colors.subCardBorder,
                            focusedTextColor = colors.textPrimary,
                            unfocusedTextColor = colors.textPrimary
                        )
                    )
                }

                // Quick Delivery Status Filter Buttons with Counts right below Date Form
                HorizontalDivider(color = colors.subCardBorder)
                Text(
                    text = "فرز حسب حالة الهدية:",
                    color = colors.textMuted,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    statusOptions.forEach { opt ->
                        val active = state.winnerStatusFilter == opt
                        val count = statusCounts.countFor(opt)
                        val accent = when (opt) {
                            WheelWinnerDeliveryFilter.ALL -> colors.cyan
                            WheelWinnerDeliveryFilter.ASSIGNED -> colors.cyan
                            WheelWinnerDeliveryFilter.DELIVERED -> colors.emerald
                            WheelWinnerDeliveryFilter.REDEEMED -> colors.gold
                            WheelWinnerDeliveryFilter.OUT_OF_STOCK -> colors.danger
                            WheelWinnerDeliveryFilter.PENDING_ASSIGNMENT -> colors.gold
                        }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) accent.copy(alpha = 0.20f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (active) accent else colors.subCardBorder),
                            modifier = Modifier
                                .defaultMinSize(minHeight = 34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSelectStatusFilter(opt) }
                        ) {
                            Text(
                                text = "${opt.labelAr} ($count)",
                                color = if (active) accent else colors.textSecondary,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.Black else FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }
        }

        if (state.winnersSubTab == AdminWinnersSubTab.DELETE) {
            // Bulk Selection Bar strictly scoped to visibleIds
            CyberGlassCard(cornerRadius = 14.dp, contentPadding = 10.dp) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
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
                                    .clickable(enabled = visibleIds.isNotEmpty() && !state.isBusy) {
                                        selectedDeleteIds = if (allVisibleSelected) {
                                            emptySet()
                                        } else {
                                            visibleIds.toSet()
                                        }
                                    }
                            ) {
                                Text(
                                    text = if (allVisibleSelected) {
                                        "إلغاء تحديد الكل"
                                    } else {
                                        "تحديد الكل (${visibleIds.size})"
                                    },
                                    color = colors.cyan,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Black,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                )
                            }
                            Text(
                                text = "المحدد: $selectedVisibleCount من ${visibleIds.size}",
                                color = colors.textMuted,
                                fontSize = 10.5.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }

                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (selectedVisibleCount > 0) colors.danger else colors.danger.copy(alpha = 0.25f),
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .clickable(enabled = selectedVisibleCount > 0 && !state.isBusy) {
                                    pendingDeleteIds = visibleIds.filter { it in selectedDeleteIds }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Rounded.DeleteForever, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = "حذف المحدد ($selectedVisibleCount)",
                                    color = Color.White,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    }
                    Text(
                        text = "النطاق الحالي: $activeScopeSummary",
                        color = colors.textMuted,
                        fontSize = 10.sp
                    )
                }
            }
        }

        if (filteredWinners.isEmpty()) {
            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 18.dp) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = "لا توجد سجلات فوز مطابقة للتصفية الحالية.",
                        color = colors.textMuted,
                        fontSize = 12.sp,
                        textAlign = TextAlign.Center
                    )
                    if (hasActiveFilters) {
                        TextButton(onClick = onResetFilters) {
                            Text("عرض كل الفائزين", color = colors.cyan, fontWeight = FontWeight.Bold)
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
                items(filteredWinners, key = { it.winner.id }) { item ->
                    val winner = item.winner
                    val statusKey = HybridSyncMath.normalizeWinnerDeliveryStatus(winner)
                    val statusLabel = HybridSyncMath.winnerDeliveryStatusArabicLabel(statusKey)
                    val statusColor = when (statusKey) {
                        "DELIVERED" -> colors.emerald
                        "REDEEMED" -> colors.gold
                        "OUT_OF_STOCK" -> colors.danger
                        else -> colors.cyan
                    }
                    val isSelectedForDelete = winner.id in selectedDeleteIds

                    if (state.winnersSubTab == AdminWinnersSubTab.DELETE) {
                        CyberGlassCard(
                            cornerRadius = 16.dp,
                            contentPadding = 10.dp,
                            modifier = Modifier.clickable(enabled = !state.isBusy) {
                                selectedDeleteIds = if (isSelectedForDelete) {
                                    selectedDeleteIds - winner.id
                                } else {
                                    selectedDeleteIds + winner.id
                                }
                            }
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Checkbox(
                                        checked = isSelectedForDelete,
                                        enabled = !state.isBusy,
                                        onCheckedChange = { checked ->
                                            selectedDeleteIds = if (checked) {
                                                selectedDeleteIds + winner.id
                                            } else {
                                                selectedDeleteIds - winner.id
                                            }
                                        },
                                        colors = CheckboxDefaults.colors(
                                            checkedColor = colors.danger,
                                            uncheckedColor = colors.textMuted
                                        )
                                    )
                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = "${winner.userName.ifBlank { "مشترك نيترو" }} · $statusLabel",
                                            color = colors.textPrimary,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                        Text(
                                            text = "UID: ${winner.uid.ifBlank { "—" }} · ${winner.userPhone}",
                                            color = colors.textMuted,
                                            fontSize = 10.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = dateFmt.format(Date(winner.wonAtMillis)),
                                            color = colors.textMuted,
                                            fontSize = 10.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        text = if (statusKey == "OUT_OF_STOCK") "نفذ المخزون" else winner.freeVoucher,
                                        color = if (statusKey == "OUT_OF_STOCK") colors.danger else colors.emerald,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace
                                    )
                                    Text(
                                        text = winner.prizeProfile.ifBlank { winner.sourceProfile },
                                        color = colors.textMuted,
                                        fontSize = 10.sp
                                    )
                                }
                            }
                        }
                    } else {
                        var statusMenuExpanded by remember(winner.id) { mutableStateOf(false) }
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.EmojiEvents,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(20.dp)
                                        )
                                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Text(
                                                text = winner.userName.ifBlank { "مشترك نيترو" } +
                                                    if (item.priorWinsCount > 0) " · فوز سابق: ${item.priorWinsCount}" else "",
                                                color = colors.textPrimary,
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.Black
                                            )
                                            Text(
                                                text = "UID: ${winner.uid.ifBlank { "—" }} · ${winner.userPhone}",
                                                color = colors.textMuted,
                                                fontSize = 10.5.sp,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            Text(
                                                text = dateFmt.format(Date(winner.wonAtMillis)),
                                                color = colors.textMuted,
                                                fontSize = 10.sp,
                                                fontFamily = FontFamily.Monospace
                                            )
                                        }
                                    }

                                    Box {
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = statusColor.copy(alpha = 0.16f),
                                            border = BorderStroke(1.dp, statusColor.copy(alpha = 0.45f)),
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable { statusMenuExpanded = true }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text(
                                                    text = statusLabel,
                                                    color = statusColor,
                                                    fontSize = 10.5.sp,
                                                    fontWeight = FontWeight.Black
                                                )
                                                Icon(
                                                    imageVector = Icons.Rounded.ArrowDropDown,
                                                    contentDescription = "تغيير حالة الهدية",
                                                    tint = statusColor,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                        }
                                        DropdownMenu(
                                            expanded = statusMenuExpanded,
                                            onDismissRequest = { statusMenuExpanded = false }
                                        ) {
                                            listOf(
                                                "ASSIGNED" to "مخصص",
                                                "DELIVERED" to "تم التسليم",
                                                "REDEEMED" to "تم التفعيل",
                                                "OUT_OF_STOCK" to "نفذ المخزون"
                                            ).forEach { (code, labelAr) ->
                                                DropdownMenuItem(
                                                    text = { Text(labelAr, fontSize = 12.sp, fontWeight = FontWeight.Bold) },
                                                    onClick = {
                                                        statusMenuExpanded = false
                                                        onUpdateDeliveryStatus(winner.id, code)
                                                    }
                                                )
                                            }
                                        }
                                    }
                                }

                                CyberSubCard(cornerRadius = 10.dp, modifier = Modifier.fillMaxWidth()) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 10.dp, vertical = 7.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = "كرت الجائزة: " + if (statusKey == "OUT_OF_STOCK") "نفذ المخزون" else winner.freeVoucher,
                                            color = if (statusKey == "OUT_OF_STOCK") colors.danger else colors.emerald,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = winner.prizeProfile.ifBlank { winner.sourceProfile },
                                            color = colors.textMuted,
                                            fontSize = 10.5.sp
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

    // Confirmation Dialog for Dual Permanent Deletion (Local + Cloud)
    val confirmIds = pendingDeleteIds
    if (confirmIds != null && confirmIds.isNotEmpty()) {
        AlertDialog(
            onDismissRequest = { pendingDeleteIds = null },
            containerColor = if (colors.isDark) NitroPalette.MidnightCard else NitroPalette.LightCard,
            titleContentColor = colors.textPrimary,
            textContentColor = colors.textSecondary,
            title = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = colors.danger)
                    Text("تأكيد الحذف النهائي للفائزين", fontWeight = FontWeight.Black, fontSize = 14.sp)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "سيتم حذف ${confirmIds.size} سجل فائز من أصل ${visibleIds.size} ظاهر نهائياً من القاعدة المحلية وسحابة Firestore مع تسجيل Tombstone يمنع عودته أثناء المزامنة.",
                        fontSize = 12.5.sp,
                        color = colors.textPrimary
                    )
                    Text(
                        text = "النطاق المحدد: $activeScopeSummary",
                        fontSize = 11.sp,
                        color = colors.cyan,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "لا يمكن التراجع عن هذا الإجراء، بينما تبقى حسابات العملاء وكروت الجوائز وسجلات الاستخدام وسجلات السهم منفصلة تماماً.",
                        fontSize = 11.sp,
                        color = colors.textMuted
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !state.isBusy,
                    onClick = {
                        onDeleteWinners(confirmIds)
                        selectedDeleteIds = selectedDeleteIds - confirmIds.toSet()
                        pendingDeleteIds = null
                    }
                ) {
                    Text("تأكيد حذف (${confirmIds.size})", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteIds = null }) {
                    Text("إلغاء", color = colors.textSecondary)
                }
            }
        )
    }
}
