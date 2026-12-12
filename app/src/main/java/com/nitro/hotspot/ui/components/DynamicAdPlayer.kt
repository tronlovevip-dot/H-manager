package com.nitro.hotspot.ui.components

import android.graphics.BitmapFactory
import android.media.MediaPlayer
import android.widget.VideoView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.nitro.hotspot.data.media.AdMediaCacheManager
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.AdRequirementMode
import com.nitro.hotspot.data.model.AdRewardClaimResult
import com.nitro.hotspot.data.model.AdType
import com.nitro.hotspot.data.repository.AdRepository
import com.nitro.hotspot.ui.theme.LocalNitroColors
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun DynamicAdPlayer(
    ad: AdCampaign,
    sessionId: String,
    placement: AdPlacement,
    adRepository: AdRepository,
    adMediaCacheManager: AdMediaCacheManager,
    onClose: (skippedEarly: Boolean) -> Unit,
    onRewardClaimed: (AdRewardClaimResult) -> Unit,
    modifier: Modifier = Modifier,
    voucherCode: String = ""
) {
    val colors = LocalNitroColors.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current

    var isForeground by remember(lifecycleOwner) {
        mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
    }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> isForeground = true
                Lifecycle.Event.ON_PAUSE -> isForeground = false
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val isMandatory = ad.requirementMode == AdRequirementMode.MANDATORY
    val requiredSeconds = remember(ad.id, placement) { ad.durationFor(placement) }

    var cachedFile by remember(ad.id, sessionId) { mutableStateOf<File?>(null) }
    var imageBitmap by remember(ad.id, sessionId) { mutableStateOf<ImageBitmap?>(null) }
    var isMediaLoading by remember(ad.id, sessionId) { mutableStateOf(ad.adType != AdType.TEXT) }
    var mediaError by remember(ad.id, sessionId) { mutableStateOf<String?>(null) }
    var elapsedSeconds by remember(ad.id, sessionId) { mutableIntStateOf(0) }
    var isCompleted by remember(ad.id, sessionId) { mutableStateOf(false) }
    var isClaiming by remember(ad.id, sessionId) { mutableStateOf(false) }
    var claimResult by remember(ad.id, sessionId) { mutableStateOf<AdRewardClaimResult?>(null) }
    var isMuted by remember(ad.id, sessionId) { mutableStateOf(true) }
    var isPlaying by remember(ad.id, sessionId) { mutableStateOf(true) }
    var videoPlayerRef by remember(ad.id, sessionId) { mutableStateOf<MediaPlayer?>(null) }
    var videoViewRef by remember(ad.id, sessionId) { mutableStateOf<VideoView?>(null) }
    var overlayVisible by remember(ad.id, sessionId) { mutableStateOf(placement != AdPlacement.OVERLAY) }

    if (placement == AdPlacement.OVERLAY) {
        LaunchedEffect(ad.id, sessionId) {
            overlayVisible = true
        }
    }

    // Register server watch session for MANDATORY ads, then load/cache media
    LaunchedEffect(ad.id, sessionId) {
        if (isMandatory && ad.rewardAttempts > 0) {
            val startRes = adRepository.startAdWatchSession(
                ad = ad,
                sessionId = sessionId,
                placement = placement,
                voucherCode = voucherCode
            )
            if (startRes.isFailure) {
                isMediaLoading = false
                mediaError = startRes.exceptionOrNull()?.localizedMessage
                    ?: "تعذر بدء جلسة التحقق من الإعلان على الخادم."
                return@LaunchedEffect
            }
        }

        if (ad.adType == AdType.TEXT) {
            isMediaLoading = false
            adRepository.recordStatEvent(ad = ad, viewsDelta = 1L)
            return@LaunchedEffect
        }

        isMediaLoading = true
        mediaError = null
        val res = adMediaCacheManager.getOrDownloadMedia(
            mediaUrl = ad.mediaUrl,
            mimeType = ad.mimeType,
            declaredSizeBytes = ad.fileSizeBytes
        )
        res.onSuccess { cached ->
            cachedFile = cached.localFile
            if (ad.adType == AdType.IMAGE) {
                val bmp = withContext(Dispatchers.IO) {
                    BitmapFactory.decodeFile(cached.localFile.absolutePath)?.asImageBitmap()
                }
                imageBitmap = bmp
                if (bmp == null) {
                    mediaError = "تعذر فك ترميز صورة الإعلان"
                }
            }
            isMediaLoading = false
            adRepository.recordStatEvent(
                ad = ad,
                viewsDelta = 1L,
                actualDownloadDelta = if (cached.cacheHit) 0L else 1L,
                downloadedBytesDelta = if (cached.cacheHit) 0L else cached.bytesTransferred
            )
        }.onFailure { err ->
            isMediaLoading = false
            mediaError = err.localizedMessage ?: "تعذر تحميل ملف الإعلان"
        }
    }

    // Foreground-only timer for TEXT & IMAGE; playback elapsed counter for VIDEO
    LaunchedEffect(ad.id, sessionId, isForeground, isMediaLoading, isCompleted, isPlaying, mediaError) {
        if (isMediaLoading || isCompleted || mediaError != null) return@LaunchedEffect
        if (!isForeground) return@LaunchedEffect

        if (ad.adType == AdType.VIDEO) {
            while (isActive && isForeground && isPlaying && !isCompleted) {
                delay(1_000L)
                elapsedSeconds += 1
            }
        } else {
            while (isActive && isForeground && !isCompleted) {
                if (elapsedSeconds >= requiredSeconds) {
                    isCompleted = true
                    break
                }
                delay(1_000L)
                elapsedSeconds += 1
                if (elapsedSeconds >= requiredSeconds) {
                    isCompleted = true
                    break
                }
            }
        }
    }

    // Sync VideoView play/pause & mute state when app pauses/resumes or user toggles controls
    LaunchedEffect(isForeground, isPlaying, isMuted, videoPlayerRef, videoViewRef) {
        videoPlayerRef?.let { mp ->
            val vol = if (isMuted) 0f else 1f
            runCatching { mp.setVolume(vol, vol) }
        }
        videoViewRef?.let { vv ->
            runCatching {
                if (isForeground && isPlaying && !isCompleted) {
                    if (!vv.isPlaying) vv.start()
                } else {
                    if (vv.isPlaying) vv.pause()
                }
            }
        }
    }

    // Handle completion & atomic reward claim
    LaunchedEffect(isCompleted, ad.id, sessionId) {
        if (!isCompleted) return@LaunchedEffect
        if (isMandatory && ad.rewardAttempts > 0) {
            if (!isClaiming && claimResult == null) {
                isClaiming = true
                val res = adRepository.claimMandatoryAdReward(
                    ad = ad,
                    sessionId = sessionId,
                    placement = placement,
                    watchedSeconds = elapsedSeconds.coerceAtLeast(1),
                    requiredSeconds = requiredSeconds,
                    mediaCompleted = true,
                    voucherCode = voucherCode
                )
                isClaiming = false
                res.onSuccess { outcome ->
                    claimResult = outcome
                    if (outcome.claimed || outcome.dailyLimitReached) {
                        onRewardClaimed(outcome)
                    }
                    if (placement == AdPlacement.OVERLAY) {
                        delay(1_800L)
                        overlayVisible = false
                        delay(260L)
                        onClose(false)
                    }
                }.onFailure { err ->
                    mediaError = err.localizedMessage ?: "تعذر تسجيل المكافأة"
                }
            }
        } else {
            adRepository.recordStatEvent(ad = ad, completedDelta = 1L)
            if (placement == AdPlacement.OVERLAY) {
                delay(450L)
                overlayVisible = false
                delay(260L)
                onClose(false)
            }
        }
    }

    fun triggerEarlyDismiss() {
        scope.launch {
            adRepository.recordStatEvent(ad = ad, skippedDelta = 1L)
            if (placement == AdPlacement.OVERLAY) {
                overlayVisible = false
                delay(240L)
            }
            onClose(true)
        }
    }

    @Composable
    fun AdCardBody(isFullScreen: Boolean = false) {
        val remainingSecs = (requiredSeconds - elapsedSeconds).coerceAtLeast(0)
        val progress = if (ad.adType == AdType.VIDEO) {
            if (isCompleted) 1f else 0.5f
        } else {
            (elapsedSeconds.toFloat() / requiredSeconds.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f)
        }

        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            CyberGlassCard(
                cornerRadius = 20.dp,
                borderColor = if (isMandatory) colors.gold.copy(alpha = 0.65f) else colors.cyan.copy(alpha = 0.55f),
                contentPadding = 12.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // Header bar
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = if (isMandatory) Icons.Rounded.CardGiftcard else Icons.Rounded.Campaign,
                                contentDescription = null,
                                tint = if (isMandatory) colors.gold else colors.cyan,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = ad.title,
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Black,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (isMandatory) colors.gold.copy(alpha = 0.16f) else colors.cyan.copy(alpha = 0.14f),
                                border = BorderStroke(
                                    1.dp,
                                    if (isMandatory) colors.gold.copy(alpha = 0.45f) else colors.cyan.copy(alpha = 0.45f)
                                )
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = if (isCompleted) Icons.Rounded.CheckCircle else Icons.Rounded.Timer,
                                        contentDescription = null,
                                        tint = if (isCompleted) colors.emerald else if (isMandatory) colors.gold else colors.cyan,
                                        modifier = Modifier.size(13.dp)
                                    )
                                    Text(
                                        text = when {
                                            isCompleted -> "مكتمل"
                                            ad.adType == AdType.VIDEO -> "فيديو (${elapsedSeconds}ث)"
                                            else -> "${remainingSecs}ث"
                                        },
                                        color = if (isCompleted) colors.emerald else colors.textPrimary,
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                            }

                            if (!isMandatory || isCompleted) {
                                Surface(
                                    shape = CircleShape,
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.subCardBorder),
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .clickable {
                                            if (isCompleted) {
                                                onClose(false)
                                            } else {
                                                triggerEarlyDismiss()
                                            }
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "إغلاق الإعلان",
                                            tint = colors.textSecondary,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Mandatory full-screen badge & reward instructions
                    if (isMandatory) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = colors.gold.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = when {
                                    ad.rewardAttempts > 0 && ad.adType == AdType.VIDEO ->
                                        "مشاهدة إلزامية بكامل الشاشة — شاهد الفيديو للحصول على +${ad.rewardAttempts} محاولات"
                                    ad.rewardAttempts > 0 ->
                                        "مشاهدة إلزامية بكامل الشاشة — أكمل (${remainingSecs}ث) للحصول على +${ad.rewardAttempts} محاولات"
                                    else ->
                                        "مشاهدة إلزامية بكامل الشاشة (${remainingSecs}ث)"
                                },
                                color = colors.gold,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }

                    // Media / Text stage
                    when (ad.adType) {
                        AdType.TEXT -> {
                            CyberSubCard(cornerRadius = 14.dp, modifier = Modifier.fillMaxWidth()) {
                                Text(
                                    text = ad.textContent,
                                    color = colors.textPrimary,
                                    fontSize = if (isFullScreen) 15.sp else 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    lineHeight = if (isFullScreen) 24.sp else 20.sp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = if (isFullScreen) 160.dp else 64.dp)
                                        .padding(if (isFullScreen) 16.dp else 12.dp)
                                )
                            }
                        }

                        AdType.IMAGE -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(
                                        min = if (isFullScreen) 240.dp else 140.dp,
                                        max = if (isFullScreen) 420.dp else 230.dp
                                    )
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(Color.Black.copy(alpha = 0.45f)),
                                contentAlignment = Alignment.Center
                            ) {
                                when {
                                    isMediaLoading -> CircularProgressIndicator(color = colors.cyan, modifier = Modifier.size(30.dp))
                                    mediaError != null -> Text(mediaError!!, color = colors.danger, fontSize = 11.5.sp)
                                    imageBitmap != null -> Image(
                                        bitmap = imageBitmap!!,
                                        contentDescription = ad.title,
                                        contentScale = if (isFullScreen) ContentScale.Fit else ContentScale.Crop,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(
                                                min = if (isFullScreen) 240.dp else 150.dp,
                                                max = if (isFullScreen) 420.dp else 230.dp
                                            )
                                    )
                                }
                            }
                        }

                        AdType.VIDEO -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(if (isFullScreen) 280.dp else 200.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(Color.Black),
                                contentAlignment = Alignment.Center
                            ) {
                                when {
                                    isMediaLoading -> CircularProgressIndicator(color = colors.cyan, modifier = Modifier.size(28.dp))
                                    mediaError != null -> Text(mediaError!!, color = colors.danger, fontSize = 11.5.sp)
                                    cachedFile != null -> {
                                        key(ad.id, sessionId, cachedFile!!.absolutePath) {
                                            AndroidView(
                                                factory = { ctx ->
                                                    VideoView(ctx).apply {
                                                        setVideoPath(cachedFile!!.absolutePath)
                                                        setOnPreparedListener { mp ->
                                                            mp.isLooping = false
                                                            val vol = if (isMuted) 0f else 1f
                                                            mp.setVolume(vol, vol)
                                                            videoPlayerRef = mp
                                                            if (isForeground && isPlaying) start()
                                                        }
                                                        setOnCompletionListener {
                                                            isCompleted = true
                                                        }
                                                        setOnErrorListener { _, _, _ ->
                                                            mediaError = "تعذر تشغيل ملف الفيديو"
                                                            true
                                                        }
                                                        videoViewRef = this
                                                    }
                                                },
                                                modifier = Modifier.fillMaxSize()
                                            )
                                            DisposableEffect(ad.id, sessionId) {
                                                onDispose {
                                                    runCatching { videoViewRef?.stopPlayback() }
                                                }
                                            }
                                        }
                                        // Mute + Play/Pause floating controls (never shows seek scrubber)
                                        Row(
                                            modifier = Modifier
                                                .align(Alignment.BottomStart)
                                                .padding(8.dp),
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Surface(
                                                shape = CircleShape,
                                                color = Color.Black.copy(alpha = 0.65f),
                                                modifier = Modifier
                                                    .size(34.dp)
                                                    .clip(CircleShape)
                                                    .clickable { isMuted = !isMuted }
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Icon(
                                                        imageVector = if (isMuted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp,
                                                        contentDescription = if (isMuted) "إلغاء كتم الصوت" else "كتم الصوت",
                                                        tint = Color.White,
                                                        modifier = Modifier.size(18.dp)
                                                    )
                                                }
                                            }
                                            Surface(
                                                shape = CircleShape,
                                                color = Color.Black.copy(alpha = 0.65f),
                                                modifier = Modifier
                                                    .size(34.dp)
                                                    .clip(CircleShape)
                                                    .clickable { isPlaying = !isPlaying }
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Icon(
                                                        imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                                        contentDescription = if (isPlaying) "إيقاف مؤقت" else "تشغيل",
                                                        tint = Color.White,
                                                        modifier = Modifier.size(18.dp)
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Progress bar (for timed Text/Image or completed video)
                    if (ad.adType != AdType.VIDEO || isCompleted) {
                        LinearProgressIndicator(
                            progress = { progress },
                            color = if (isCompleted) colors.emerald else if (isMandatory) colors.gold else colors.cyan,
                            trackColor = colors.subCardBorder,
                            strokeCap = StrokeCap.Round,
                            modifier = Modifier.fillMaxWidth().height(6.dp)
                        )
                    }

                    if (!isForeground && !isCompleted) {
                        Text(
                            text = "تم إيقاف العداد مؤقتاً لأن التطبيق بالخلفية",
                            color = colors.textMuted,
                            fontSize = 10.5.sp
                        )
                    }

                    // Completion feedback or Skip button
                    if (isCompleted && claimResult != null) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.emerald.copy(alpha = 0.16f),
                            border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.55f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = claimResult!!.messageAr,
                                color = colors.emerald,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Black,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    } else if (isMandatory && !isCompleted) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.gold.copy(alpha = 0.08f),
                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.30f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 40.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Timer,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    text = if (ad.adType == AdType.VIDEO) {
                                        "شاهد الفيديو حتى نهايته لاحتساب المكافأة تلقائياً"
                                    } else {
                                        "يرجى إتمام مشاهدة الإعلان (${remainingSecs}ث متبقية)"
                                    },
                                    color = colors.gold,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (isMandatory) {
        Dialog(
            onDismissRequest = {},
            properties = DialogProperties(
                dismissOnBackPress = false,
                dismissOnClickOutside = false,
                usePlatformDefaultWidth = false
            )
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xF5040712))
                    .systemBarsPadding()
                    .padding(14.dp)
                    .verticalScroll(rememberScrollState()),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .widthIn(max = 540.dp)
                ) {
                    AdCardBody(isFullScreen = true)
                }
            }
        }
    } else if (placement == AdPlacement.OVERLAY) {
        Box(modifier = modifier.fillMaxSize()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.35f))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { triggerEarlyDismiss() }
                    )
            )

            AnimatedVisibility(
                visible = overlayVisible,
                enter = slideInHorizontally(
                    initialOffsetX = { -it },
                    animationSpec = tween(380)
                ) + fadeIn(tween(300)),
                exit = slideOutHorizontally(
                    targetOffsetX = { -it },
                    animationSpec = tween(260)
                ) + fadeOut(tween(220)),
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = 12.dp, end = 12.dp, bottom = 84.dp)
                    .widthIn(max = 390.dp)
            ) {
                AdCardBody(isFullScreen = false)
            }
        }
    } else {
        Box(modifier = modifier.fillMaxWidth()) {
            AdCardBody(isFullScreen = false)
        }
    }
}
