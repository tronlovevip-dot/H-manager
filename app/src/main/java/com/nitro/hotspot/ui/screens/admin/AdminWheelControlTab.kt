package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoGraph
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.WheelControlMath
import com.nitro.hotspot.utils.WheelGovernanceConfig
import com.nitro.hotspot.utils.WheelOddsMode
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun AdminWheelControlTab(
    governance: WheelGovernanceConfig,
    isBusy: Boolean,
    onSave: (WheelGovernanceConfig) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val context = LocalContext.current

    var draft by remember { mutableStateOf(governance) }
    var unifiedError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(governance) {
        draft = governance
        unifiedError = null
    }

    val validation = remember(draft) {
        WheelControlMath.validateWheelGovernanceConfig(draft)
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Header Summary Card: Win % vs Auto Lose %
        CyberGlassCard(
            cornerRadius = 18.dp,
            borderColor = colors.gold.copy(alpha = 0.45f),
            contentPadding = 14.dp
        ) {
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
                        imageVector = Icons.Rounded.Tune,
                        contentDescription = null,
                        tint = colors.gold,
                        modifier = Modifier.size(20.dp)
                    )
                    Column {
                        Text(
                            text = "التحكم بلعبة بطائق نيترو والمحاولات",
                            color = colors.textPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Black
                        )
                        Text(
                            text = "التفعيل، نسبة الخدش، نسب الفوز، ومحاولات كل فئة كرت",
                            color = colors.textMuted,
                            fontSize = 10.5.sp
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                CyberSubCard(cornerRadius = 12.dp, modifier = Modifier.weight(1f)) {
                    Column(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text("احتمال الفوز الإجمالي", color = colors.textMuted, fontSize = 10.sp)
                        Text(
                            text = "${String.format(Locale.US, "%.1f", validation.totalWinProbability)}%",
                            color = if (validation.totalWinProbability > 100.0) colors.danger else colors.emerald,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
                CyberSubCard(cornerRadius = 12.dp, modifier = Modifier.weight(1f)) {
                    Column(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text("احتمال الخسارة (تلقائي)", color = colors.textMuted, fontSize = 10.sp)
                        Text(
                            text = "${String.format(Locale.US, "%.1f", validation.loseProbability)}%",
                            color = colors.cyan,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Visual Progress Ratio Bar
            val winFraction = (validation.totalWinProbability.toFloat() / 100f).coerceIn(0f, 1f)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(8.dp)
                    .clip(CircleShape)
                    .background(colors.trackBg)
            ) {
                if (winFraction > 0f) {
                    Box(
                        modifier = Modifier
                            .weight(winFraction.coerceAtLeast(0.01f))
                            .height(8.dp)
                            .background(if (validation.totalWinProbability > 100.0) colors.danger else colors.emerald)
                    )
                }
                if (1f - winFraction > 0f) {
                    Box(
                        modifier = Modifier
                            .weight((1f - winFraction).coerceAtLeast(0.01f))
                            .height(8.dp)
                            .background(colors.cyan.copy(alpha = 0.35f))
                    )
                }
            }
        }

        // Section 0: Nitro Scratch Cards Live Controls (gameEnabled + revealThresholdPercent)
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "تفعيل لعبة بطائق نيترو",
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black
                        )
                        Text(
                            text = if (draft.gameEnabled) "متاحة حالياً للعملاء في صفحة اللعبة" else "متوقفة مؤقتاً عن العملاء",
                            color = if (draft.gameEnabled) colors.emerald else colors.danger,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Switch(
                        checked = draft.gameEnabled,
                        onCheckedChange = { checked ->
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            draft = draft.copy(gameEnabled = checked)
                        },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = colors.emerald,
                            uncheckedThumbColor = Color.White,
                            uncheckedTrackColor = colors.trackBg
                        )
                    )
                }

                HorizontalDivider(color = colors.divider)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "نسبة الكشط المطلوبة لكشف النتيجة:",
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "${draft.revealThresholdPercent}%",
                        color = colors.cyan,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.Monospace
                    )
                }

                Slider(
                    value = draft.revealThresholdPercent.toFloat(),
                    onValueChange = { raw ->
                        draft = draft.copy(
                            revealThresholdPercent = WheelControlMath.clampRevealThresholdPercent(raw.roundToInt())
                        )
                    },
                    valueRange = WheelControlMath.MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT.toFloat()..WheelControlMath.MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT.toFloat(),
                    steps = 13,
                    colors = SliderDefaults.colors(
                        thumbColor = colors.cyan,
                        activeTrackColor = colors.cyan
                    )
                )
            }
        }

        // Section 1: Card Tier First-Login Attempts Table
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.CreditCard,
                    contentDescription = null,
                    tint = colors.cyan,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = "محاولات أول تسجيل دخول حسب فئة الكرت",
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Black
                )
            }
            Text(
                text = "فئات مستخرجة فعلياً من باقات الشبكة. تُمنح المحاولات مرة واحدة فقط لكل كرت.",
                color = colors.textMuted,
                fontSize = 10.5.sp,
                modifier = Modifier.padding(top = 3.dp, bottom = 10.dp)
            )

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                draft.cardTierRules.forEach { tier ->
                    CyberSubCard(
                        cornerRadius = 12.dp,
                        borderColor = if (tier.enabled) colors.cyan.copy(alpha = 0.35f) else colors.subCardBorder,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 10.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Text(
                                    text = tier.label,
                                    color = colors.textPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "الحجم: ${tier.sizeLabel}",
                                    color = colors.textMuted,
                                    fontSize = 10.sp
                                )
                            }

                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            val next = WheelControlMath.clampAttempts(tier.initialAttempts - 1)
                                            draft = draft.copy(
                                                cardTierRules = draft.cardTierRules.map {
                                                    if (it.tierId == tier.tierId) it.copy(initialAttempts = next) else it
                                                }
                                            )
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            Icons.Rounded.Remove,
                                            contentDescription = "إنقاص",
                                            tint = colors.cyan,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }

                                Text(
                                    text = "${tier.initialAttempts}",
                                    color = colors.gold,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Black,
                                    fontFamily = FontFamily.Monospace,
                                    modifier = Modifier.padding(horizontal = 4.dp)
                                )

                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            val next = WheelControlMath.clampAttempts(tier.initialAttempts + 1)
                                            draft = draft.copy(
                                                cardTierRules = draft.cardTierRules.map {
                                                    if (it.tierId == tier.tierId) it.copy(initialAttempts = next) else it
                                                }
                                            )
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            Icons.Rounded.Add,
                                            contentDescription = "زيادة",
                                            tint = colors.cyan,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }

                                Switch(
                                    checked = tier.enabled,
                                    onCheckedChange = { checked ->
                                        draft = draft.copy(
                                            cardTierRules = draft.cardTierRules.map {
                                                if (it.tierId == tier.tierId) it.copy(enabled = checked) else it
                                            }
                                        )
                                    },
                                    colors = SwitchDefaults.colors(
                                        checkedThumbColor = Color.White,
                                        checkedTrackColor = colors.emerald,
                                        uncheckedThumbColor = Color.White,
                                        uncheckedTrackColor = colors.trackBg
                                    )
                                )
                            }
                        }
                    }
                }
            }
        }

        // Section 2: Prize Odds Control (CUSTOM vs UNIFIED)
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.AutoGraph,
                    contentDescription = null,
                    tint = colors.gold,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = "التحكم باحتمالات الفوز بالجوائز",
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Black
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            // Mode Switcher
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf(
                    WheelOddsMode.CUSTOM to "احتمالات مخصصة لكل فئة",
                    WheelOddsMode.UNIFIED to "احتمال موحد للمحدد"
                ).forEach { (mode, label) ->
                    val active = draft.oddsMode == mode
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (active) colors.gold.copy(alpha = 0.20f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (active) colors.gold else colors.subCardBorder),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable {
                                unifiedError = null
                                draft = draft.copy(oddsMode = mode)
                            }
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = label,
                                color = if (active) colors.gold else colors.textSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            if (draft.oddsMode == WheelOddsMode.UNIFIED) {
                Spacer(modifier = Modifier.height(10.dp))
                var unifiedText by remember(draft.unifiedRatePercent) {
                    mutableStateOf(
                        if (draft.unifiedRatePercent % 1.0 == 0.0) {
                            draft.unifiedRatePercent.toInt().toString()
                        } else {
                            draft.unifiedRatePercent.toString()
                        }
                    )
                }

                CyberSubCard(
                    cornerRadius = 12.dp,
                    borderColor = colors.gold.copy(alpha = 0.40f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "حدّد الفئات أدناه ثم طبّق النسبة الموحدة عليها (بدون تعديل الفئات غير المحددة):",
                            color = colors.textSecondary,
                            fontSize = 10.5.sp
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedTextField(
                                value = unifiedText,
                                onValueChange = { raw ->
                                    val clean = raw.filter { it.isDigit() || it == '.' }
                                    unifiedText = clean
                                    unifiedError = null
                                    val num = clean.toDoubleOrNull()
                                    if (num != null) {
                                        draft = draft.copy(
                                            unifiedRatePercent = WheelControlMath.clampProbability(num)
                                        )
                                    }
                                },
                                label = { Text("النسبة %", fontSize = 10.5.sp) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                textStyle = TextStyle(
                                    color = colors.textPrimary,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                ),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = colors.gold,
                                    unfocusedBorderColor = colors.subCardBorder
                                ),
                                modifier = Modifier.weight(1f)
                            )

                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = colors.gold.copy(alpha = 0.18f),
                                border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.65f)),
                                modifier = Modifier
                                    .defaultMinSize(minHeight = 48.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        val res = WheelControlMath.applyUnifiedRateToSelectedPrizeTiers(
                                            prizeOddsRules = draft.prizeOddsRules,
                                            selectedTierIds = draft.selectedPrizeTierIds,
                                            unifiedRatePercent = unifiedText.toDoubleOrNull()
                                                ?: draft.unifiedRatePercent
                                        )
                                        if (!res.first) {
                                            unifiedError = res.second.first
                                        } else {
                                            unifiedError = null
                                            draft = draft.copy(prizeOddsRules = res.second.second)
                                        }
                                    }
                            ) {
                                Box(
                                    contentAlignment = Alignment.Center,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                                ) {
                                    Text(
                                        text = "تطبيق على المحدد",
                                        color = colors.gold,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (!unifiedError.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = unifiedError.orEmpty(),
                    color = colors.danger,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(modifier = Modifier.height(10.dp))
            HorizontalDivider(color = colors.divider)
            Spacer(modifier = Modifier.height(10.dp))

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                draft.prizeOddsRules.forEach { rule ->
                    val isSelected = rule.tierId in draft.selectedPrizeTierIds
                    var probText by remember(rule.tierId, rule.probabilityPercent) {
                        mutableStateOf(
                            if (rule.probabilityPercent % 1.0 == 0.0) {
                                rule.probabilityPercent.toInt().toString()
                            } else {
                                rule.probabilityPercent.toString()
                            }
                        )
                    }

                    CyberSubCard(
                        cornerRadius = 12.dp,
                        borderColor = if (rule.enabled) colors.emerald.copy(alpha = 0.40f) else colors.subCardBorder,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            if (draft.oddsMode == WheelOddsMode.UNIFIED) {
                                Checkbox(
                                    checked = isSelected,
                                    onCheckedChange = { checked ->
                                        val nextIds = if (checked) {
                                            (draft.selectedPrizeTierIds + rule.tierId).distinct()
                                        } else {
                                            draft.selectedPrizeTierIds.filterNot { it == rule.tierId }
                                        }
                                        draft = draft.copy(selectedPrizeTierIds = nextIds)
                                    },
                                    colors = CheckboxDefaults.colors(checkedColor = colors.gold)
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.Rounded.Casino,
                                    contentDescription = null,
                                    tint = if (rule.enabled) colors.emerald else colors.textMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                            }

                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = rule.prizeProfile,
                                    color = colors.textPrimary,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = if (rule.enabled) "مفعّل: ${rule.probabilityPercent}%" else "معطّل (0%)",
                                    color = if (rule.enabled) colors.emerald else colors.textMuted,
                                    fontSize = 10.sp
                                )
                            }

                            OutlinedTextField(
                                value = probText,
                                onValueChange = { raw ->
                                    val clean = raw.filter { it.isDigit() || it == '.' }
                                    probText = clean
                                    val num = clean.toDoubleOrNull()
                                    if (num != null) {
                                        val clamped = WheelControlMath.clampProbability(num)
                                        draft = draft.copy(
                                            prizeOddsRules = draft.prizeOddsRules.map {
                                                if (it.tierId == rule.tierId) {
                                                    it.copy(
                                                        probabilityPercent = clamped,
                                                        enabled = clamped > 0.0 && it.enabled
                                                    )
                                                } else {
                                                    it
                                                }
                                            }
                                        )
                                    }
                                },
                                enabled = draft.oddsMode == WheelOddsMode.CUSTOM,
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                suffix = { Text("%", fontSize = 10.sp) },
                                textStyle = TextStyle(
                                    color = colors.textPrimary,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                ),
                                modifier = Modifier.width(86.dp)
                            )

                            Switch(
                                checked = rule.enabled,
                                onCheckedChange = { checked ->
                                    draft = draft.copy(
                                        prizeOddsRules = draft.prizeOddsRules.map {
                                            if (it.tierId == rule.tierId) it.copy(enabled = checked) else it
                                        }
                                    )
                                },
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = Color.White,
                                    checkedTrackColor = colors.emerald,
                                    uncheckedThumbColor = Color.White,
                                    uncheckedTrackColor = colors.trackBg
                                )
                            )
                        }
                    }
                }
            }
        }

        if (!validation.valid) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.danger.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.55f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.WarningAmber,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = "يرجى تصحيح الإعدادات قبل الحفظ:",
                            color = colors.danger,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                    validation.errorsAr.forEach { err ->
                        Text(
                            text = "• $err",
                            color = colors.danger,
                            fontSize = 10.5.sp
                        )
                    }
                }
            }
        }

        // Save Action Button
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = if (validation.valid && !isBusy) {
                colors.emerald.copy(alpha = 0.22f)
            } else {
                colors.subCardFill
            },
            border = BorderStroke(
                1.2.dp,
                if (validation.valid && !isBusy) colors.emerald else colors.subCardBorder
            ),
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 50.dp)
                .clip(RoundedCornerShape(14.dp))
                .clickable(enabled = validation.valid && !isBusy) {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                    onSave(draft)
                }
        ) {
            Row(
                modifier = Modifier.padding(vertical = 12.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = if (validation.valid) Icons.Rounded.Save else Icons.Rounded.CheckCircle,
                    contentDescription = null,
                    tint = if (validation.valid && !isBusy) colors.emerald else colors.textMuted,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = if (isBusy) "جاري الحفظ..." else "حفظ إعدادات بطائق نيترو",
                    color = if (validation.valid && !isBusy) colors.emerald else colors.textMuted,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Black
                )
            }
        }
    }
}
