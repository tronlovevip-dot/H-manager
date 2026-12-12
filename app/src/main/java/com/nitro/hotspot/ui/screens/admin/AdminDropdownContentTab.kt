package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.PortalDropdownContentConfig

private enum class AndroidDropdownSubTab(val title: String, val icon: ImageVector) {
    PRICES("أسعار الكروت", Icons.Rounded.Sell),
    SALES("أماكن البيع", Icons.Rounded.LocationOn),
    NETWORK("الشبكة والتواصل", Icons.Rounded.Info)
}

@Composable
fun AdminDropdownContentTab(
    config: HotspotConfig,
    isBusy: Boolean,
    onSave: (PortalDropdownContentConfig, onDone: () -> Unit) -> Unit,
    onResetDefaults: (onDone: () -> Unit) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = colors.cyan,
        unfocusedBorderColor = colors.subCardBorder,
        focusedTextColor = colors.textPrimary,
        unfocusedTextColor = colors.textPrimary,
        focusedLabelColor = colors.cyan,
        unfocusedLabelColor = colors.textMuted,
        focusedPlaceholderColor = colors.textMuted,
        unfocusedPlaceholderColor = colors.textMuted,
        cursorColor = colors.cyan
    )
    val baseExtracted = remember(config) { DropdownContentMath.extractFromConfig(config) }

    var subTab by remember { mutableStateOf(AndroidDropdownSubTab.PRICES) }
    var draft by remember { mutableStateOf(baseExtracted) }
    var isDirty by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf<String?>(null) }
    var salesFilter by remember { mutableStateOf("") }
    var newSalesPoint by remember { mutableStateOf("") }
    var newNote by remember { mutableStateOf("") }
    var showResetDialog by remember { mutableStateOf(false) }

    LaunchedEffect(baseExtracted) {
        if (!isDirty) {
            draft = baseExtracted
        }
    }

    fun mutateDraft(transform: (PortalDropdownContentConfig) -> PortalDropdownContentConfig) {
        isDirty = true
        localError = null
        draft = transform(draft)
    }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 12.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.gold.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.40f)),
                        modifier = Modifier.size(40.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Layers,
                            contentDescription = null,
                            tint = colors.gold,
                            modifier = Modifier.padding(9.dp)
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "تحرير نوافذ القائمة المنسدلة",
                            color = colors.textPrimary,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Black
                        )
                        Text(
                            text = "تعديل الأسعار، العروض، أماكن البيع، وبيانات الشبكة مع مزامنة سحابية فورية",
                            color = colors.textMuted,
                            fontSize = 10.5.sp
                        )
                    }
                }

                Text(
                    text = "الباقات: ${draft.packages.size}  •  أماكن البيع: ${draft.salesPoints.size}  •  الملاحظات: ${draft.notes.size}" +
                        if (isDirty) "  •  تعديلات غير محفوظة" else "",
                    color = if (isDirty) colors.gold else colors.textSecondary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.subCardFill,
                        border = BorderStroke(1.dp, colors.subCardBorder),
                        modifier = Modifier
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(enabled = !isBusy) {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                showResetDialog = true
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(Icons.Rounded.Restore, contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(16.dp))
                            Text("استعادة الافتراضي", color = colors.textSecondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.cyan.copy(alpha = 0.20f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.60f)),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(enabled = !isBusy) {
                                val sanitized = DropdownContentMath.sanitize(draft, baseExtracted)
                                val check = DropdownContentMath.validate(sanitized)
                                if (!check.valid) {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                                    localError = check.errorAr
                                } else {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                    onSave(sanitized) {
                                        draft = sanitized
                                        isDirty = false
                                        localError = null
                                    }
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Rounded.Save, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(6.dp))
                            Text(
                                text = if (isBusy) "جاري الحفظ..." else if (isDirty) "حفظ التعديلات *" else "حفظ التعديلات",
                                color = colors.cyan,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }
                }

                if (!localError.isNullOrBlank()) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.danger.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = localError.orEmpty(),
                            color = colors.danger,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
            }
        }

        // 3 Sub-Tabs Matching Dropdown Windows
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            AndroidDropdownSubTab.entries.forEach { item ->
                val active = subTab == item
                val count = when (item) {
                    AndroidDropdownSubTab.PRICES -> draft.packages.size
                    AndroidDropdownSubTab.SALES -> draft.salesPoints.size
                    AndroidDropdownSubTab.NETWORK -> draft.notes.size
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (active) colors.cyan.copy(alpha = 0.18f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (active) colors.cyan else colors.subCardBorder),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 44.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            subTab = item
                        }
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = item.icon,
                                contentDescription = null,
                                tint = if (active) colors.cyan else colors.textMuted,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "($count)",
                                color = if (active) colors.cyan else colors.textMuted,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Text(
                            text = item.title,
                            color = if (active) colors.cyan else colors.textSecondary,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Black,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        when (subTab) {
            AndroidDropdownSubTab.PRICES -> {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentPadding = PaddingValues(bottom = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "الكروت والباقات (${draft.packages.size})",
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.emerald.copy(alpha = 0.15f),
                                border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.45f)),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable {
                                        if (draft.packages.size >= DropdownContentMath.MAX_PACKAGES) {
                                            localError = "الحد الأقصى للباقات هو ${DropdownContentMath.MAX_PACKAGES} باقة."
                                            return@clickable
                                        }
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        mutateDraft { prev ->
                                            prev.copy(
                                                packages = prev.packages + PackageItem(
                                                    title = "باقة جديدة ${prev.packages.size + 1}",
                                                    time = "24 ساعة",
                                                    size = "1 جيجا",
                                                    speed = "اختيارية",
                                                    price = "500 ريال"
                                                )
                                            )
                                        }
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(15.dp))
                                    Text("إضافة باقة", color = colors.emerald, fontSize = 11.sp, fontWeight = FontWeight.Black)
                                }
                            }
                        }
                    }

                    itemsIndexed(draft.packages) { idx, pkg ->
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "باقة #${idx + 1}",
                                        color = colors.cyan,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = colors.subCardFill,
                                            modifier = Modifier
                                                .size(32.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable(enabled = idx > 0) {
                                                    mutateDraft { it.copy(packages = DropdownContentMath.moveItem(it.packages, idx, true)) }
                                                }
                                        ) {
                                            Icon(Icons.Rounded.KeyboardArrowUp, contentDescription = "لأعلى", tint = colors.textSecondary, modifier = Modifier.padding(6.dp))
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = colors.subCardFill,
                                            modifier = Modifier
                                                .size(32.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable(enabled = idx < draft.packages.lastIndex) {
                                                    mutateDraft { it.copy(packages = DropdownContentMath.moveItem(it.packages, idx, false)) }
                                                }
                                        ) {
                                            Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "لأسفل", tint = colors.textSecondary, modifier = Modifier.padding(6.dp))
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = colors.danger.copy(alpha = 0.14f),
                                            modifier = Modifier
                                                .size(32.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable {
                                                    if (draft.packages.size <= 1) {
                                                        localError = "يجب الإبقاء على باقة واحدة على الأقل داخل أسعار الكروت."
                                                        return@clickable
                                                    }
                                                    mutateDraft { prev ->
                                                        prev.copy(packages = prev.packages.filterIndexed { i, _ -> i != idx })
                                                    }
                                                }
                                        ) {
                                            Icon(Icons.Rounded.DeleteOutline, contentDescription = "حذف", tint = colors.danger, modifier = Modifier.padding(6.dp))
                                        }
                                    }
                                }

                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = pkg.title,
                                        onValueChange = { v ->
                                            mutateDraft { prev ->
                                                prev.copy(packages = prev.packages.mapIndexed { i, item -> if (i == idx) item.copy(title = v) else item })
                                            }
                                        },
                                        label = { Text("اسم الباقة", fontSize = 10.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedTextField(
                                        value = pkg.price,
                                        onValueChange = { v ->
                                            mutateDraft { prev ->
                                                prev.copy(packages = prev.packages.mapIndexed { i, item -> if (i == idx) item.copy(price = v) else item })
                                            }
                                        },
                                        label = { Text("السعر", fontSize = 10.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                }

                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = pkg.size,
                                        onValueChange = { v ->
                                            mutateDraft { prev ->
                                                prev.copy(packages = prev.packages.mapIndexed { i, item -> if (i == idx) item.copy(size = v) else item })
                                            }
                                        },
                                        label = { Text("الحجم", fontSize = 10.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedTextField(
                                        value = pkg.time,
                                        onValueChange = { v ->
                                            mutateDraft { prev ->
                                                prev.copy(packages = prev.packages.mapIndexed { i, item -> if (i == idx) item.copy(time = v) else item })
                                            }
                                        },
                                        label = { Text("المدة", fontSize = 10.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedTextField(
                                        value = pkg.speed,
                                        onValueChange = { v ->
                                            mutateDraft { prev ->
                                                prev.copy(packages = prev.packages.mapIndexed { i, item -> if (i == idx) item.copy(speed = v) else item })
                                            }
                                        },
                                        label = { Text("السرعة", fontSize = 10.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }

                    item {
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                            OutlinedTextField(
                                value = draft.offers,
                                onValueChange = { v -> mutateDraft { it.copy(offers = v) } },
                                label = { Text("نص العرض الخاص (أسفل أسعار الكروت)", fontSize = 11.sp) },
                                minLines = 2,
                                maxLines = 4,
                                shape = RoundedCornerShape(12.dp),
                                colors = fieldColors,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
            }

            AndroidDropdownSubTab.SALES -> {
                val filteredEntries = remember(draft.salesPoints, salesFilter) {
                    val q = salesFilter.trim().lowercase()
                    draft.salesPoints.mapIndexed { idx, value -> idx to value }
                        .filter { (_, v) -> q.isEmpty() || v.lowercase().contains(q) }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = newSalesPoint,
                            onValueChange = { newSalesPoint = it },
                            placeholder = { Text("أضف نقطة بيع جديدة...", fontSize = 11.sp) },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = fieldColors,
                            modifier = Modifier.weight(1f)
                        )
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.emerald.copy(alpha = 0.16f),
                            border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.45f)),
                            modifier = Modifier
                                .defaultMinSize(minHeight = 48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    val cleaned = newSalesPoint.trim()
                                    if (cleaned.isEmpty()) return@clickable
                                    if (draft.salesPoints.size >= DropdownContentMath.MAX_SALES_POINTS) {
                                        localError = "الحد الأقصى لنقاط البيع هو ${DropdownContentMath.MAX_SALES_POINTS} نقطة."
                                        return@clickable
                                    }
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    newSalesPoint = ""
                                    mutateDraft { it.copy(salesPoints = it.salesPoints + cleaned) }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(16.dp))
                                Text("إضافة", color = colors.emerald, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                            }
                        }
                    }

                    OutlinedTextField(
                        value = salesFilter,
                        onValueChange = { salesFilter = it },
                        placeholder = { Text("تصفية نقاط البيع...", fontSize = 11.sp) },
                        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = colors.textMuted) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors,
                        modifier = Modifier.fillMaxWidth()
                    )

                    LazyColumn(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                        contentPadding = PaddingValues(bottom = 18.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        itemsIndexed(filteredEntries, key = { _, entry -> entry.first }) { _, (origIdx, pointText) ->
                            CyberSubCard(cornerRadius = 12.dp, modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier.padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = "نقطة #${origIdx + 1}",
                                            color = colors.cyan,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = colors.subCardFill,
                                                modifier = Modifier
                                                    .size(30.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable(enabled = origIdx > 0) {
                                                        mutateDraft { it.copy(salesPoints = DropdownContentMath.moveItem(it.salesPoints, origIdx, true)) }
                                                    }
                                            ) {
                                                Icon(Icons.Rounded.KeyboardArrowUp, contentDescription = "لأعلى", tint = colors.textSecondary, modifier = Modifier.padding(5.dp))
                                            }
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = colors.subCardFill,
                                                modifier = Modifier
                                                    .size(30.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable(enabled = origIdx < draft.salesPoints.lastIndex) {
                                                        mutateDraft { it.copy(salesPoints = DropdownContentMath.moveItem(it.salesPoints, origIdx, false)) }
                                                    }
                                            ) {
                                                Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "لأسفل", tint = colors.textSecondary, modifier = Modifier.padding(5.dp))
                                            }
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = colors.danger.copy(alpha = 0.14f),
                                                modifier = Modifier
                                                    .size(30.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable {
                                                        mutateDraft { prev ->
                                                            prev.copy(salesPoints = prev.salesPoints.filterIndexed { i, _ -> i != origIdx })
                                                        }
                                                    }
                                            ) {
                                                Icon(Icons.Rounded.DeleteOutline, contentDescription = "حذف", tint = colors.danger, modifier = Modifier.padding(5.dp))
                                            }
                                        }
                                    }
                                    OutlinedTextField(
                                        value = pointText,
                                        onValueChange = { valNext ->
                                            mutateDraft { prev ->
                                                prev.copy(salesPoints = prev.salesPoints.mapIndexed { i, item -> if (i == origIdx) valNext else item })
                                            }
                                        },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }
                        }
                    }
                }
            }

            AndroidDropdownSubTab.NETWORK -> {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentPadding = PaddingValues(bottom = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "بيانات الشبكة وأرقام التواصل",
                                    color = colors.textPrimary,
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Black
                                )
                                OutlinedTextField(
                                    value = draft.networkBannerTitle,
                                    onValueChange = { v -> mutateDraft { it.copy(networkBannerTitle = v) } },
                                    label = { Text("عنوان الشبكة", fontSize = 10.5.sp) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    colors = fieldColors,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                OutlinedTextField(
                                    value = draft.loginEndpoint,
                                    onValueChange = { v -> mutateDraft { it.copy(loginEndpoint = v) } },
                                    label = { Text("رابط بوابة الهوتسبوت", fontSize = 10.5.sp) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    colors = fieldColors,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = draft.whatsappNumber,
                                        onValueChange = { v -> mutateDraft { it.copy(whatsappNumber = v) } },
                                        label = { Text("واتساب", fontSize = 10.5.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedTextField(
                                        value = draft.phoneNumber,
                                        onValueChange = { v -> mutateDraft { it.copy(phoneNumber = v) } },
                                        label = { Text("الاتصال", fontSize = 10.5.sp) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        colors = fieldColors,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                                OutlinedTextField(
                                    value = draft.smsErrorNumber,
                                    onValueChange = { v -> mutateDraft { it.copy(smsErrorNumber = v) } },
                                    label = { Text("رقم رسائل الأعطال (SMS)", fontSize = 10.5.sp) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    colors = fieldColors,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                OutlinedTextField(
                                    value = draft.textSlider,
                                    onValueChange = { v -> mutateDraft { it.copy(textSlider = v) } },
                                    label = { Text("نبذة تعريفية عن الشبكة", fontSize = 10.5.sp) },
                                    minLines = 2,
                                    maxLines = 4,
                                    shape = RoundedCornerShape(12.dp),
                                    colors = fieldColors,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }

                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedTextField(
                                value = newNote,
                                onValueChange = { newNote = it },
                                placeholder = { Text("أضف ملاحظة جديدة...", fontSize = 11.sp) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                colors = fieldColors,
                                modifier = Modifier.weight(1f)
                            )
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = colors.emerald.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.45f)),
                                modifier = Modifier
                                    .defaultMinSize(minHeight = 48.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        val cleaned = newNote.trim()
                                        if (cleaned.isEmpty()) return@clickable
                                        if (draft.notes.size >= DropdownContentMath.MAX_NOTES) {
                                            localError = "الحد الأقصى للملاحظات هو ${DropdownContentMath.MAX_NOTES} ملاحظة."
                                            return@clickable
                                        }
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        newNote = ""
                                        mutateDraft { it.copy(notes = it.notes + cleaned) }
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(16.dp))
                                    Text("إضافة", color = colors.emerald, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                                }
                            }
                        }
                    }

                    itemsIndexed(draft.notes) { idx, noteText ->
                        CyberSubCard(cornerRadius = 12.dp, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                OutlinedTextField(
                                    value = noteText,
                                    onValueChange = { valNext ->
                                        mutateDraft { prev ->
                                            prev.copy(notes = prev.notes.mapIndexed { i, item -> if (i == idx) valNext else item })
                                        }
                                    },
                                    shape = RoundedCornerShape(12.dp),
                                    colors = fieldColors,
                                    modifier = Modifier.weight(1f)
                                )
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = colors.danger.copy(alpha = 0.14f),
                                    modifier = Modifier
                                        .size(34.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            mutateDraft { prev ->
                                                prev.copy(notes = prev.notes.filterIndexed { i, _ -> i != idx })
                                            }
                                        }
                                ) {
                                    Icon(Icons.Rounded.DeleteOutline, contentDescription = "حذف", tint = colors.danger, modifier = Modifier.padding(7.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showResetDialog) {
        AlertDialog(
            onDismissRequest = { showResetDialog = false },
            containerColor = if (colors.isDark) NitroPalette.MidnightCard else NitroPalette.LightCard,
            titleContentColor = colors.textPrimary,
            textContentColor = colors.textSecondary,
            title = { Text("استعادة البيانات الافتراضية", fontWeight = FontWeight.Black) },
            text = {
                Text(
                    text = "سيتم استبدال أسعار الكروت وأماكن البيع ومعلومات الشبكة بالقيم الافتراضية على المحلي والسحابة.",
                    fontSize = 12.sp
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showResetDialog = false
                        onResetDefaults {
                            isDirty = false
                            localError = null
                        }
                    }
                ) {
                    Text("تأكيد الاستعادة", color = colors.gold, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showResetDialog = false }) { Text("إلغاء", color = colors.textSecondary) }
            }
        )
    }
}
