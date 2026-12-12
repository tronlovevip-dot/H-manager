package com.nitro.hotspot.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.History
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.SavedCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.CardValidationResult
import com.nitro.hotspot.utils.PredictiveIntelligenceMath
import kotlin.math.roundToInt

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VoucherCommandDeck(
    cardInput: String,
    onCardChange: (String) -> Unit,
    cardValidation: CardValidationResult,
    showCardError: Boolean,
    showCardSuccess: Boolean,
    shakeTrigger: Int,
    isConnecting: Boolean,
    savedCards: List<SavedCard>,
    onSelectSavedCard: (String) -> Unit,
    onRemoveSavedCard: (String) -> Unit,
    onSubmit: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var showHistoryTray by remember { mutableStateOf(false) }

    val shakeOffset = remember { Animatable(0f) }
    LaunchedEffect(shakeTrigger) {
        if (shakeTrigger > 0) {
            val sequence = listOf(-14f, 14f, -10f, 10f, -6f, 6f, 0f)
            sequence.forEach { target ->
                shakeOffset.animateTo(target, tween(durationMillis = 48))
            }
        }
    }

    val fieldBorderColor by animateColorAsState(
        targetValue = when {
            showCardError -> colors.danger
            showCardSuccess -> colors.cyan
            else -> colors.pillBorder
        },
        label = "card_field_border"
    )

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // In RTL, the first child in Row sits cleanly on the RIGHT side
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            DigitalFingerprintLoginButton(
                isConnecting = isConnecting,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                    onSubmit()
                }
            )

            Surface(
                shape = RoundedCornerShape(18.dp),
                color = colors.pillFill,
                border = BorderStroke(1.3.dp, fieldBorderColor),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .offset { IntOffset(shakeOffset.value.roundToInt(), 0) }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.CreditCard,
                        contentDescription = null,
                        tint = colors.gold,
                        modifier = Modifier
                            .padding(start = 4.dp)
                            .size(20.dp)
                    )

                    OutlinedTextField(
                        value = cardInput,
                        onValueChange = { incoming ->
                            val isBulkPaste = incoming.length - cardInput.length >= 4 &&
                                incoming.any { !it.isDigit() }
                            val cleaned = if (isBulkPaste) {
                                PredictiveIntelligenceMath.extractSmartVoucherCode(incoming)
                                    .ifEmpty { incoming }
                            } else {
                                incoming
                            }
                            onCardChange(cleaned)
                        },
                        modifier = Modifier.weight(1f),
                        singleLine = true,
                        label = {
                            Text(
                                text = "أدخل رقم الكرت هنا",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1
                            )
                        },
                        textStyle = TextStyle(
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = colors.textPrimary
                        ),
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Ascii,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(onDone = { onSubmit() }),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = Color.Transparent,
                            unfocusedBorderColor = Color.Transparent,
                            errorBorderColor = Color.Transparent,
                            focusedLabelColor = colors.cyan,
                            unfocusedLabelColor = colors.textMuted,
                            cursorColor = colors.cyan
                        ),
                        trailingIcon = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (cardInput.isNotEmpty()) {
                                    IconButton(
                                        onClick = {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            onCardChange("")
                                        },
                                        modifier = Modifier.size(36.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "مسح رقم الكرت",
                                            tint = colors.textMuted,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                                if (showCardSuccess) {
                                    Icon(
                                        imageVector = Icons.Rounded.CheckCircle,
                                        contentDescription = "رقم الكرت صالح",
                                        tint = colors.cyan,
                                        modifier = Modifier
                                            .padding(end = 2.dp)
                                            .size(18.dp)
                                    )
                                }
                            }
                        }
                    )

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (showHistoryTray) colors.cyan.copy(alpha = 0.20f) else colors.subCardFill,
                        border = BorderStroke(
                            1.dp,
                            if (showHistoryTray) colors.cyan.copy(alpha = 0.55f) else colors.subCardBorder
                        ),
                        modifier = Modifier
                            .defaultMinSize(minWidth = 46.dp, minHeight = 46.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                showHistoryTray = !showHistoryTray
                            }
                            .semantics { contentDescription = "الكروت المحفوظة" }
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.History,
                                contentDescription = null,
                                tint = if (showHistoryTray) colors.cyan else colors.textSecondary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            }
        }

        // Expandable Saved Vouchers Tray
        AnimatedVisibility(
            visible = showHistoryTray,
            enter = fadeIn(spring(stiffness = Spring.StiffnessMediumLow)) + expandVertically(),
            exit = fadeOut() + shrinkVertically()
        ) {
            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "الكروت الأخيرة المحفوظة",
                        color = colors.textSecondary,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "إغلاق",
                        color = colors.cyan,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { showHistoryTray = false }
                            .padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }

                Spacer(modifier = Modifier.height(8.dp))

                if (savedCards.isEmpty()) {
                    Text(
                        text = "لا توجد كروت محفوظة بعد",
                        color = colors.textMuted,
                        fontSize = 12.sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 6.dp)
                    )
                } else {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        savedCards.forEach { saved ->
                            CyberSubCard(
                                cornerRadius = 12.dp,
                                borderColor = colors.cyan.copy(alpha = 0.28f)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    CompositionLocalProvider(
                                        LocalLayoutDirection provides LayoutDirection.Ltr
                                    ) {
                                        Text(
                                            text = saved.username,
                                            color = colors.textPrimary,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            modifier = Modifier
                                                .clickable {
                                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                    onSelectSavedCard(saved.username)
                                                    showHistoryTray = false
                                                }
                                                .padding(horizontal = 12.dp, vertical = 10.dp)
                                        )
                                    }
                                    Box(
                                        modifier = Modifier
                                            .clickable {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                onRemoveSavedCard(saved.username)
                                            }
                                            .padding(horizontal = 10.dp, vertical = 10.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.DeleteOutline,
                                            contentDescription = "حذف الكرت ${saved.username}",
                                            tint = colors.danger.copy(alpha = 0.85f),
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Inline validation alert
        AnimatedVisibility(
            visible = showCardError && cardValidation.error != null,
            enter = fadeIn() + expandVertically(),
            exit = fadeOut() + shrinkVertically()
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.danger.copy(alpha = 0.13f),
                border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.36f))
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ErrorOutline,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(17.dp)
                        )
                        Text(
                            text = cardValidation.error.orEmpty(),
                            color = colors.danger,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Text(
                        text = "إعادة المحاولة",
                        color = colors.danger,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        textDecoration = TextDecoration.Underline,
                        modifier = Modifier
                            .clickable { onSubmit() }
                            .padding(start = 8.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun DigitalFingerprintLoginButton(
    isConnecting: Boolean,
    onClick: () -> Unit
) {
    val colors = LocalNitroColors.current
    val transition = rememberInfiniteTransition(label = "bio_scanner")

    val sonarScale by transition.animateFloat(
        initialValue = 0.92f,
        targetValue = 1.20f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "bio_sonar_scale"
    )
    val sonarAlpha by transition.animateFloat(
        initialValue = 0.55f,
        targetValue = 0.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "bio_sonar_alpha"
    )
    val scanLinePos by transition.animateFloat(
        initialValue = 0.14f,
        targetValue = 0.86f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1750, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "bio_scan_pos"
    )

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = colors.cyberCardFill,
        border = BorderStroke(1.3.dp, colors.cyan.copy(alpha = 0.55f)),
        shadowElevation = if (colors.isDark) 10.dp else 4.dp,
        modifier = Modifier
            .width(96.dp)
            .defaultMinSize(minHeight = 68.dp)
            .clip(RoundedCornerShape(18.dp))
            .clickable(enabled = !isConnecting, onClick = onClick)
            .semantics {
                contentDescription = if (isConnecting) "جاري التحقق وتسجيل الدخول" else "تسجيل الدخول بالبصمة"
            }
    ) {
        Box(
            modifier = Modifier
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            colors.cyan.copy(alpha = 0.18f),
                            Color.Transparent
                        )
                    )
                )
                .padding(horizontal = 8.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Box(
                    modifier = Modifier.size(42.dp),
                    contentAlignment = Alignment.Center
                ) {
                    // Sonar outer ring
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .scale(sonarScale)
                            .alpha(sonarAlpha)
                            .background(Color.Transparent, RoundedCornerShape(12.dp))
                    )
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.cyan.copy(alpha = 0.13f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                        modifier = Modifier.size(40.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            // 4 cyber corner reticles + moving horizontal scan laser
                            Canvas(modifier = Modifier.matchParentSize()) {
                                val w = size.width
                                val h = size.height
                                val pad = 4f
                                val corner = 9f
                                // Top-Right
                                drawLine(colors.gold, Offset(w - pad - corner, pad), Offset(w - pad, pad), 2.5f)
                                drawLine(colors.gold, Offset(w - pad, pad), Offset(w - pad, pad + corner), 2.5f)
                                // Top-Left
                                drawLine(colors.cyan, Offset(pad, pad), Offset(pad + corner, pad), 2.5f)
                                drawLine(colors.cyan, Offset(pad, pad), Offset(pad, pad + corner), 2.5f)
                                // Bottom-Right
                                drawLine(colors.cyan, Offset(w - pad - corner, h - pad), Offset(w - pad, h - pad), 2.5f)
                                drawLine(colors.cyan, Offset(w - pad, h - pad - corner), Offset(w - pad, h - pad), 2.5f)
                                // Bottom-Left
                                drawLine(colors.gold, Offset(pad, h - pad), Offset(pad + corner, h - pad), 2.5f)
                                drawLine(colors.gold, Offset(pad, h - pad - corner), Offset(pad, h - pad), 2.5f)

                                val beamY = h * scanLinePos
                                drawLine(
                                    color = colors.cyan,
                                    start = Offset(pad + 2f, beamY),
                                    end = Offset(w - pad - 2f, beamY),
                                    strokeWidth = 3f,
                                    cap = StrokeCap.Round
                                )
                            }

                            if (isConnecting) {
                                CircularProgressIndicator(
                                    color = colors.cyan,
                                    strokeWidth = 2.2.dp,
                                    modifier = Modifier.size(22.dp)
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.Rounded.Fingerprint,
                                    contentDescription = null,
                                    tint = colors.textPrimary,
                                    modifier = Modifier.size(25.dp)
                                )
                            }
                        }
                    }
                }

                Text(
                    text = if (isConnecting) "جاري التحقق" else "تسجيل الدخول",
                    color = colors.textPrimary,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 1
                )
            }
        }
    }
}
