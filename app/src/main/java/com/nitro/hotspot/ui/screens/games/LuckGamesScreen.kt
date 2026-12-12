package com.nitro.hotspot.ui.screens.games

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.BookmarkAdded
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SentimentDissatisfied
import androidx.compose.material.icons.rounded.Style
import androidx.compose.material.icons.rounded.TouchApp
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.media.AdMediaCacheManager
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.NitroScratchCardSlot
import com.nitro.hotspot.data.repository.AdRepository
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.components.DynamicAdPlayer
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.screens.auth.NitroAuthFeedbackBanner
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.viewmodel.LuckGameViewModel
import kotlin.math.roundToInt

private val NitroDeepPurpleTop = Color(0xFF3E1978)
private val NitroDeepPurpleBottom = Color(0xFF16072E)
private val NitroRimCyan = Color(0xFF00F0FF)

@Composable
fun LuckGamesScreen(
    viewModel: LuckGameViewModel,
    adRepository: AdRepository,
    adMediaCacheManager: AdMediaCacheManager
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var copiedNotice by remember { mutableStateOf(false) }

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            // Pure black #000000 header with dead-center emblem
            Surface(
                color = NitroPalette.PureBlack,
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = "بطائق نيترو",
                        color = Color(0xFFF0F7FF),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Black,
                        modifier = Modifier.align(Alignment.CenterStart)
                    )

                    NitroCyberEmblem(
                        siteName = state.siteName,
                        modifier = Modifier.align(Alignment.Center),
                        width = 114.dp,
                        height = 46.dp
                    )

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0x14FFFFFF),
                        border = BorderStroke(
                            1.dp,
                            (if (state.remainingAttempts > 0) colors.gold else colors.textMuted)
                                .copy(alpha = 0.55f)
                        ),
                        modifier = Modifier.align(Alignment.CenterEnd)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.CardGiftcard,
                                contentDescription = null,
                                tint = colors.gold,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "${state.remainingAttempts}/${state.totalAttempts}",
                                color = colors.gold,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 580.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    NitroAuthFeedbackBanner(
                        message = state.errorMessage,
                        isError = true,
                        onDismiss = viewModel::dismissError
                    )

                    if (!state.adRewardNotice.isNullOrBlank()) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.emerald.copy(alpha = 0.16f),
                            border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.55f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .clickable { viewModel.dismissAdRewardNotice() }
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CheckCircle,
                                    contentDescription = null,
                                    tint = colors.emerald,
                                    modifier = Modifier.size(18.dp)
                                )
                                Text(
                                    text = state.adRewardNotice.orEmpty(),
                                    color = colors.emerald,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Black,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }

                    // NITRO Scratch Cards Header & Attempts Card
                    CyberGlassCard(
                        cornerRadius = 20.dp,
                        borderColor = if (state.canPlay) {
                            NitroRimCyan.copy(alpha = 0.55f)
                        } else {
                            colors.cyberCardBorder
                        },
                        contentPadding = 14.dp
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Text(
                                    text = "بطائق نيترو | NITRO SCRATCH CARDS",
                                    color = NitroRimCyan,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.Black
                                )
                                Text(
                                    text = "اختر بطاقتك واكتشف حظك",
                                    color = colors.textPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Text(
                                    text = "جوائز نيترو بانتظار اكتشافها",
                                    color = colors.textMuted,
                                    fontSize = 11.5.sp
                                )
                            }

                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = colors.subCardFill,
                                border = BorderStroke(
                                    1.2.dp,
                                    (if (state.remainingAttempts > 0) colors.gold else colors.danger)
                                        .copy(alpha = 0.55f)
                                )
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(2.dp)
                                ) {
                                    Text(
                                        text = "المحاولات المتاحة",
                                        color = colors.textMuted,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        text = "${state.remainingAttempts}",
                                        color = if (state.remainingAttempts > 0) colors.gold else colors.danger,
                                        fontSize = 22.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        CyberSubCard(
                            cornerRadius = 12.dp,
                            borderColor = NitroRimCyan.copy(alpha = 0.35f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.TouchApp,
                                    contentDescription = null,
                                    tint = NitroRimCyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "اضغط على البطاقة واسحب بإصبعك لكشف النتيجة",
                                    color = colors.textSecondary,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }

                        if (!state.gameEnabled) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.danger.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.50f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "لعبة بطائق نيترو متوقفة حالياً من الإدارة العليا.",
                                    color = colors.danger,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        } else if (state.remainingAttempts <= 0) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.gold.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "نفذت محاولاتك المتاحة حالياً — شاهد إعلاناً للحصول على محاولات إضافية أو تواصل مع الإدارة.",
                                    color = colors.gold,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        }
                    }

                    // Wheel Placement Dynamic Ad Player or Watch-Ad Trigger (retained shared placement)
                    val wheelAd = state.activeWheelAd
                    if (wheelAd != null) {
                        DynamicAdPlayer(
                            ad = wheelAd,
                            sessionId = state.wheelAdSessionId,
                            placement = AdPlacement.WHEEL,
                            adRepository = adRepository,
                            adMediaCacheManager = adMediaCacheManager,
                            onClose = { viewModel.dismissWheelAd() },
                            onRewardClaimed = { res -> viewModel.onWheelAdRewardClaimed(res) },
                            voucherCode = state.activeVoucher
                        )
                    } else if (state.eligibleWheelAdsCount > 0) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.gold.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.48f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 46.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    viewModel.requestNextWheelAd()
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CardGiftcard,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = "للحصول على محاولات إضافية اضغط على الإعلان",
                                    color = colors.gold,
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    } else if (state.hasWheelAdsInConfig) {
                        CyberSubCard(
                            cornerRadius = 12.dp,
                            borderColor = colors.gold.copy(alpha = 0.30f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "تم بلوغ الحد اليومي لمشاهدة الإعلانات لهذا اليوم — يتجدد تلقائياً غداً",
                                color = colors.gold,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 10.dp)
                            )
                        }
                    }

                    // Revealed Free Gift Voucher Banner (quick summary below grid controls)
                    if (state.revealedFreeVoucher.isNotBlank()) {
                        CyberGlassCard(
                            cornerRadius = 22.dp,
                            borderColor = colors.emerald.copy(alpha = 0.78f),
                            contentPadding = 16.dp
                        ) {
                            Column(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Verified,
                                        contentDescription = null,
                                        tint = colors.emerald,
                                        modifier = Modifier.size(22.dp)
                                    )
                                    Text(
                                        text = "مبروك! فزت بجائزة من بطائق نيترو",
                                        color = colors.emerald,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                }

                                if (state.prizeProfile.isNotBlank()) {
                                    Text(
                                        text = "باقة الجائزة: ${state.prizeProfile}",
                                        color = colors.gold,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }

                                CyberSubCard(
                                    cornerRadius = 14.dp,
                                    borderColor = colors.gold.copy(alpha = 0.60f),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 14.dp, vertical = 12.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(
                                                text = state.revealedFreeVoucher,
                                                color = colors.textPrimary,
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Black,
                                                fontFamily = FontFamily.Monospace
                                            )
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = colors.cyan.copy(alpha = 0.18f),
                                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.55f)),
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable {
                                                    val ok = AndroidSystemBridge.copyToClipboard(
                                                        context,
                                                        "NITRO Gift Voucher",
                                                        state.revealedFreeVoucher
                                                    )
                                                    if (ok) {
                                                        copiedNotice = true
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                                    }
                                                }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(
                                                    imageVector = if (copiedNotice) {
                                                        Icons.Rounded.CheckCircle
                                                    } else {
                                                        Icons.Rounded.ContentCopy
                                                    },
                                                    contentDescription = "نسخ",
                                                    tint = colors.cyan,
                                                    modifier = Modifier.size(15.dp)
                                                )
                                                Text(
                                                    text = if (copiedNotice) "تم النسخ" else "نسخ",
                                                    color = colors.cyan,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.ExtraBold
                                                )
                                            }
                                        }
                                    }
                                }

                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.BookmarkAdded,
                                        contentDescription = null,
                                        tint = colors.gold,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = "تم حفظ الكود تلقائياً في صندوق الهدايا بحسابك",
                                        color = colors.gold,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }

                    // 6-Card Scratch Deck Stage (3 columns x 2 rows)
                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 14.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Style,
                                    contentDescription = null,
                                    tint = NitroRimCyan,
                                    modifier = Modifier.size(18.dp)
                                )
                                Text(
                                    text = "مجموعة البطاقات الست",
                                    color = NitroRimCyan,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                            Text(
                                text = "${state.revealedCountInRound} / 6 مكشوفة",
                                color = colors.gold,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace
                            )
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        val cards = state.activeRound?.cards.orEmpty()
                        if (state.isCreatingRound && cards.isEmpty()) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(220.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    CircularProgressIndicator(color = NitroRimCyan, strokeWidth = 2.5.dp)
                                    Text(
                                        text = "جاري تجهيز 6 بطائق نيترو...",
                                        color = colors.textMuted,
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        } else {
                            val shimmerTransition = rememberInfiniteTransition(label = "nitro_card_shimmer")
                            val shimmerProgress by shimmerTransition.animateFloat(
                                initialValue = 0f,
                                targetValue = 1f,
                                animationSpec = infiniteRepeatable(
                                    animation = tween(durationMillis = 3800, easing = LinearEasing),
                                    repeatMode = RepeatMode.Reverse
                                ),
                                label = "shimmer_phase"
                            )

                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                cards.chunked(3).forEach { rowCards ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        rowCards.forEach { card ->
                                            NitroMiniScratchCard(
                                                card = card,
                                                gameEnabled = state.gameEnabled,
                                                canInteract = state.gameEnabled && (card.revealed || state.remainingAttempts > 0),
                                                shimmerPhase = shimmerProgress,
                                                onClick = {
                                                    copiedNotice = false
                                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                    viewModel.openCardForScratch(
                                                        card = card,
                                                        onErrorHaptic = {
                                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                                                        }
                                                    )
                                                },
                                                modifier = Modifier.weight(1f)
                                            )
                                        }
                                        repeat(3 - rowCards.size) {
                                            Spacer(modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }

                        if (state.allSixRevealed) {
                            Spacer(modifier = Modifier.height(14.dp))
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = if (state.canPlay) {
                                    NitroRimCyan.copy(alpha = 0.20f)
                                } else {
                                    colors.subCardFill
                                },
                                border = BorderStroke(
                                    1.4.dp,
                                    if (state.canPlay) NitroRimCyan else colors.subCardBorder
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .defaultMinSize(minHeight = 50.dp)
                                    .clip(RoundedCornerShape(16.dp))
                                    .clickable(enabled = !state.isCreatingRound) {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                                        viewModel.requestNextSixCardsRound(
                                            onErrorHaptic = {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                                            }
                                        )
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(14.dp),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Refresh,
                                        contentDescription = null,
                                        tint = if (state.canPlay) NitroRimCyan else colors.textMuted,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = when {
                                            state.isCreatingRound -> "جاري تحضير 6 بطاقات جديدة..."
                                            state.canPlay -> "عرض المزيد (6 بطاقات جديدة)"
                                            else -> "عرض المزيد (يتطلب محاولة متاحة)"
                                        },
                                        color = if (state.canPlay) NitroRimCyan else colors.textMuted,
                                        fontSize = 13.5.sp,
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

    val zoomedCard = state.selectedCardForZoom
    if (zoomedCard != null) {
        NitroZoomedScratchDialog(
            card = zoomedCard,
            revealThresholdPercent = state.revealThresholdPercent,
            isBusy = state.isRequestingPlay,
            onThresholdReached = {
                viewModel.revealScratchedCard(
                    card = zoomedCard,
                    onWinHaptic = { AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS) },
                    onLoseHaptic = { AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT) },
                    onErrorHaptic = { AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR) }
                )
            },
            onCopyCode = { code ->
                val ok = AndroidSystemBridge.copyToClipboard(context, "NITRO Gift Code", code)
                if (ok) {
                    copiedNotice = true
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                }
                ok
            },
            onDismiss = viewModel::dismissZoomModal
        )
    }
}

@Composable
private fun NitroMiniScratchCard(
    card: NitroScratchCardSlot,
    gameEnabled: Boolean,
    canInteract: Boolean,
    shimmerPhase: Float,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val borderTint = when {
        !card.revealed -> if (canInteract) NitroRimCyan.copy(alpha = 0.78f) else colors.subCardBorder
        card.outcome == NitroCardOutcome.WIN -> colors.emerald
        card.outcome == NitroCardOutcome.PENDING_STOCK -> colors.gold
        else -> colors.subCardBorder
    }

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = Color.Transparent,
        border = BorderStroke(1.4.dp, borderTint),
        modifier = modifier
            .height(134.dp)
            .clip(RoundedCornerShape(18.dp))
            .clickable(enabled = gameEnabled || card.revealed, onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(NitroDeepPurpleTop, NitroDeepPurpleBottom)
                    )
                )
                .padding(7.dp)
        ) {
            if (!card.revealed) {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "NITRO",
                            color = NitroRimCyan,
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Black,
                            letterSpacing = 0.8.sp
                        )
                        Text(
                            text = "#${card.cardIndex + 1}",
                            color = Color(0xFFBFA8E8),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace
                        )
                    }

                    // Metallic Silver Foil Scratch Window (NO prize/code shown before scratch)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(vertical = 5.dp)
                            .clip(RoundedCornerShape(11.dp))
                            .background(
                                Brush.linearGradient(
                                    colors = listOf(
                                        Color(0xFF94A3B8),
                                        Color(0xFFE2E8F0),
                                        Color(0xFFCBD5E1),
                                        Color(0xFFF1F5F9),
                                        Color(0xFF64748B)
                                    )
                                )
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.linearGradient(
                                        colors = listOf(
                                            Color.Transparent,
                                            Color.White.copy(alpha = 0.24f),
                                            Color.Transparent
                                        ),
                                        start = Offset(x = -160f + shimmerPhase * 420f, y = 0f),
                                        end = Offset(x = -20f + shimmerPhase * 420f, y = 140f)
                                    )
                                )
                        )
                        if (!gameEnabled) {
                            Icon(
                                imageVector = Icons.Rounded.Lock,
                                contentDescription = "متوقف",
                                tint = Color(0xFF1E293B),
                                modifier = Modifier.size(22.dp)
                            )
                        } else {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = "?",
                                    color = Color(0xFF1E1B4B),
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Black
                                )
                                Text(
                                    text = "اكشط",
                                    color = Color(0xFF334155),
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    }

                    Text(
                        text = if (canInteract) "جاهزة للكشط" else "بدون محاولة",
                        color = if (canInteract) Color(0xFFE2E8F0) else colors.textMuted,
                        fontSize = 8.5.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1
                    )
                }
            } else {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "#${card.cardIndex + 1} مكشوفة",
                        color = Color(0xFFC4B5FD),
                        fontSize = 8.5.sp,
                        fontWeight = FontWeight.Bold
                    )

                    Icon(
                        imageVector = when (card.outcome) {
                            NitroCardOutcome.WIN -> Icons.Rounded.EmojiEvents
                            NitroCardOutcome.PENDING_STOCK -> Icons.Rounded.HourglassTop
                            else -> Icons.Rounded.SentimentDissatisfied
                        },
                        contentDescription = null,
                        tint = when (card.outcome) {
                            NitroCardOutcome.WIN -> colors.gold
                            NitroCardOutcome.PENDING_STOCK -> colors.gold
                            else -> Color(0xFF94A3B8)
                        },
                        modifier = Modifier.size(26.dp)
                    )

                    Text(
                        text = when (card.outcome) {
                            NitroCardOutcome.WIN -> "فوز! ${card.prizeProfile.take(14)}"
                            NitroCardOutcome.PENDING_STOCK -> "بانتظار التجهيز"
                            else -> "حظ أوفر"
                        },
                        color = when (card.outcome) {
                            NitroCardOutcome.WIN -> colors.emerald
                            NitroCardOutcome.PENDING_STOCK -> colors.gold
                            else -> Color(0xFFCBD5E1)
                        },
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Black,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun NitroZoomedScratchDialog(
    card: NitroScratchCardSlot,
    revealThresholdPercent: Int,
    isBusy: Boolean,
    onThresholdReached: () -> Unit,
    onCopyCode: (String) -> Boolean,
    onDismiss: () -> Unit
) {
    val colors = LocalNitroColors.current
    val strokes = remember(card.cardId) { mutableStateListOf<List<Offset>>() }
    var currentStroke by remember(card.cardId) { mutableStateOf<List<Offset>>(emptyList()) }
    val cols = 12
    val rows = 8
    val clearedCells = remember(card.cardId) { BooleanArray(cols * rows) }
    var clearedCount by remember(card.cardId) { mutableIntStateOf(0) }
    var canvasSize by remember(card.cardId) { mutableStateOf(Size.Zero) }
    var revealTriggered by remember(card.cardId) { mutableStateOf(card.revealed) }
    var copiedLocal by remember(card.cardId) { mutableStateOf(false) }

    LaunchedEffect(card.revealed) {
        if (card.revealed) {
            revealTriggered = true
        }
    }

    val scratchPercent = ((clearedCount.toFloat() / (cols * rows).toFloat()) * 100f)
        .roundToInt()
        .coerceIn(0, 100)

    fun markBrushAt(point: Offset) {
        val w = canvasSize.width
        val h = canvasSize.height
        if (w <= 0f || h <= 0f || revealTriggered || card.revealed) return
        val cellW = w / cols
        val cellH = h / rows
        val cx = (point.x / cellW).toInt()
        val cy = (point.y / cellH).toInt()
        for (dy in -1..1) {
            for (dx in -1..1) {
                val nx = cx + dx
                val ny = cy + dy
                if (nx in 0 until cols && ny in 0 until rows) {
                    val idx = ny * cols + nx
                    if (!clearedCells[idx]) {
                        clearedCells[idx] = true
                        clearedCount++
                    }
                }
            }
        }
        val nextPct = ((clearedCount.toFloat() / (cols * rows).toFloat()) * 100f).roundToInt()
        if (nextPct >= revealThresholdPercent && !revealTriggered) {
            revealTriggered = true
            onThresholdReached()
        }
    }

    Dialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xE8050814))
                .clickable(enabled = !isBusy) { onDismiss() }
                .padding(18.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                shape = RoundedCornerShape(26.dp),
                color = NitroDeepPurpleBottom,
                border = BorderStroke(1.8.dp, NitroRimCyan.copy(alpha = 0.85f)),
                modifier = Modifier
                    .widthIn(max = 380.dp)
                    .fillMaxWidth()
                    .clickable(enabled = false) {}
            ) {
                Column(
                    modifier = Modifier
                        .background(Brush.verticalGradient(listOf(NitroDeepPurpleTop, NitroDeepPurpleBottom)))
                        .padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AutoAwesome,
                                contentDescription = null,
                                tint = NitroRimCyan,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = "بطاقة نيترو #${card.cardIndex + 1}",
                                color = Color.White,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Black
                            )
                        }

                        Surface(
                            shape = CircleShape,
                            color = Color.White.copy(alpha = 0.12f),
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .clickable(enabled = !isBusy, onClick = onDismiss)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "إغلاق",
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }

                    // Interactive Scratch Foil Surface over Sealed Outcome Card
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(228.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .background(Color(0xFF0E0521)),
                        contentAlignment = Alignment.Center
                    ) {
                        // Bottom Reveal Layer (strictly hidden unless revealed == true)
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            if (!card.revealed) {
                                if (isBusy) {
                                    CircularProgressIndicator(color = NitroRimCyan, strokeWidth = 3.dp)
                                    Spacer(modifier = Modifier.height(10.dp))
                                    Text(
                                        text = "جاري اعتماد النتيجة...",
                                        color = NitroRimCyan,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                } else {
                                    Text(
                                        text = "اسحب بإصبعك لكشط الطبقة الفضية",
                                        color = Color(0xFFD8B4FE),
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Bold,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            } else {
                                when (card.outcome) {
                                    NitroCardOutcome.WIN -> {
                                        Icon(
                                            imageVector = Icons.Rounded.EmojiEvents,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(34.dp)
                                        )
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = "مبروك الفوز!",
                                            color = colors.emerald,
                                            fontSize = 17.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                        if (card.prizeProfile.isNotBlank()) {
                                            Text(
                                                text = card.prizeProfile,
                                                color = colors.gold,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(8.dp))
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = Color.White.copy(alpha = 0.08f),
                                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.60f)),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(horizontal = 12.dp, vertical = 8.dp),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                                    Text(
                                                        text = card.prizeCode,
                                                        color = Color.White,
                                                        fontSize = 17.sp,
                                                        fontWeight = FontWeight.Black,
                                                        fontFamily = FontFamily.Monospace
                                                    )
                                                }
                                                Surface(
                                                    shape = RoundedCornerShape(8.dp),
                                                    color = NitroRimCyan.copy(alpha = 0.22f),
                                                    modifier = Modifier
                                                        .clip(RoundedCornerShape(8.dp))
                                                        .clickable {
                                                            if (onCopyCode(card.prizeCode)) {
                                                                copiedLocal = true
                                                            }
                                                        }
                                                ) {
                                                    Text(
                                                        text = if (copiedLocal) "تم النسخ" else "نسخ",
                                                        color = NitroRimCyan,
                                                        fontSize = 11.5.sp,
                                                        fontWeight = FontWeight.Black,
                                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                                    )
                                                }
                                            }
                                        }
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = "حُفظت تلقائياً في صندوق الهدايا بحسابك",
                                            color = Color(0xFFA7F3D0),
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }

                                    NitroCardOutcome.PENDING_STOCK -> {
                                        Icon(
                                            imageVector = Icons.Rounded.HourglassTop,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(34.dp)
                                        )
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = "فزت بجائزة ${card.prizeProfile}",
                                            color = colors.gold,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Black,
                                            textAlign = TextAlign.Center
                                        )
                                        Text(
                                            text = card.statusMessageAr.ifBlank {
                                                "تم تسجيل فوزك وبانتظار توفر كرت جائزة من الإدارة."
                                            },
                                            color = Color(0xFFE2E8F0),
                                            fontSize = 11.5.sp,
                                            textAlign = TextAlign.Center
                                        )
                                    }

                                    else -> {
                                        Icon(
                                            imageVector = Icons.Rounded.SentimentDissatisfied,
                                            contentDescription = null,
                                            tint = Color(0xFF94A3B8),
                                            modifier = Modifier.size(36.dp)
                                        )
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = "حظ أوفر",
                                            color = Color.White,
                                            fontSize = 18.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                        Text(
                                            text = "جرّب بطاقة أخرى في هذه المجموعة!",
                                            color = Color(0xFFCBD5E1),
                                            fontSize = 12.sp,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                }
                            }
                        }

                        // Metallic Silver Scratch Canvas (only rendered while unrevealed)
                        if (!card.revealed) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                                    .pointerInput(card.cardId, revealTriggered) {
                                        detectTapGestures { pos ->
                                            if (!revealTriggered) {
                                                strokes.add(listOf(pos, pos + Offset(1f, 1f)))
                                                markBrushAt(pos)
                                            }
                                        }
                                    }
                                    .pointerInput(card.cardId, revealTriggered) {
                                        detectDragGestures(
                                            onDragStart = { start ->
                                                if (!revealTriggered) {
                                                    currentStroke = listOf(start)
                                                    markBrushAt(start)
                                                }
                                            },
                                            onDrag = { change, _ ->
                                                change.consume()
                                                if (!revealTriggered) {
                                                    currentStroke = currentStroke + change.position
                                                    markBrushAt(change.position)
                                                }
                                            },
                                            onDragEnd = {
                                                if (currentStroke.isNotEmpty()) {
                                                    strokes.add(currentStroke)
                                                    currentStroke = emptyList()
                                                }
                                            },
                                            onDragCancel = {
                                                if (currentStroke.isNotEmpty()) {
                                                    strokes.add(currentStroke)
                                                    currentStroke = emptyList()
                                                }
                                            }
                                        )
                                    }
                            ) {
                                Canvas(modifier = Modifier.fillMaxSize()) {
                                    canvasSize = size
                                    drawRect(
                                        brush = Brush.linearGradient(
                                            colors = listOf(
                                                Color(0xFF7B8798),
                                                Color(0xFFE5EAF0),
                                                Color(0xFF9AA5B4),
                                                Color(0xFFF3F6FA),
                                                Color(0xFF64748B)
                                            )
                                        )
                                    )

                                    val strokeWidthPx = 46.dp.toPx()
                                    fun drawClearStroke(pts: List<Offset>) {
                                        if (pts.isEmpty()) return
                                        if (pts.size == 1) {
                                            drawCircle(
                                                color = Color.Transparent,
                                                radius = strokeWidthPx / 2f,
                                                center = pts.first(),
                                                blendMode = BlendMode.Clear
                                            )
                                            return
                                        }
                                        val path = Path().apply {
                                            moveTo(pts.first().x, pts.first().y)
                                            for (i in 1 until pts.size) {
                                                lineTo(pts[i].x, pts[i].y)
                                            }
                                        }
                                        drawPath(
                                            path = path,
                                            color = Color.Transparent,
                                            style = Stroke(
                                                width = strokeWidthPx,
                                                cap = StrokeCap.Round,
                                                join = StrokeJoin.Round
                                            ),
                                            blendMode = BlendMode.Clear
                                        )
                                    }

                                    strokes.forEach(::drawClearStroke)
                                    if (currentStroke.isNotEmpty()) {
                                        drawClearStroke(currentStroke)
                                    }
                                }

                                if (scratchPercent < 15 && !isBusy) {
                                    Column(
                                        modifier = Modifier.align(Alignment.Center),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Text(
                                            text = "NITRO SCRATCH",
                                            color = Color(0xFF1E1B4B),
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Black,
                                            letterSpacing = 1.4.sp
                                        )
                                        Text(
                                            text = "اسحب بإصبعك لكشط البطاقة",
                                            color = Color(0xFF334155),
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Text(
                        text = if (card.revealed) {
                            "تم كشف نتيجة البطاقة بنجاح"
                        } else {
                            "نسبة الكشط: $scratchPercent% · المطلوب للكشف: $revealThresholdPercent%"
                        },
                        color = if (card.revealed) colors.emerald else NitroRimCyan,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}
