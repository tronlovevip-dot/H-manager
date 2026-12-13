package com.nitro.hotspot.ui.components

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.view.ViewGroup
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ImageSearch
import androidx.compose.material.icons.rounded.QrCode2
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.common.util.concurrent.ListenableFuture
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import java.util.concurrent.Executors

@Composable
fun QRScannerDialog(
    open: Boolean,
    onDismiss: () -> Unit,
    onVoucherDetected: (String) -> Unit
) {
    if (!open) return

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val colors = LocalNitroColors.current

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var manualPayload by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }
    var detectedOnce by remember { mutableStateOf(false) }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
        if (!granted) {
            errorText = "تعذر الوصول إلى الكاميرا — يمكنك مسح صورة QR أو لصق الرمز يدوياً أدناه"
        }
    }

    val barcodeScanner = remember {
        val options = BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
        BarcodeScanning.getClient(options)
    }

    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        errorText = null
        try {
            val image = InputImage.fromFilePath(context, uri)
            barcodeScanner.process(image)
                .addOnSuccessListener { barcodes ->
                    val raw = barcodes.firstOrNull()?.rawValue.orEmpty()
                    val parsed = HotspotLogic.parseVoucherFromQrPayload(raw)
                    if (parsed != null) {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                        onVoucherDetected(parsed)
                        onDismiss()
                    } else {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                        errorText = "لم يتم العثور على رمز QR صالح داخل الصورة"
                    }
                }
                .addOnFailureListener {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                    errorText = "تعذر قراءة الصورة، يمكنك إدخال الرمز يدوياً أدناه"
                }
        } catch (_: Exception) {
            errorText = "تعذر فتح الصورة المختارة"
        }
    }

    DisposableEffect(Unit) {
        if (!hasCameraPermission) {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
        onDispose {
            barcodeScanner.close()
        }
    }

    val laserTransition = rememberInfiniteTransition(label = "qr_laser")
    val laserPos by laserTransition.animateFloat(
        initialValue = 0.15f,
        targetValue = 0.85f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1500, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "qr_laser_pos"
    )

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xD2070B14))
                .padding(14.dp),
            contentAlignment = Alignment.Center
        ) {
            GlassDockContainer(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                cornerRadius = 26.dp,
                contentPadding = 16.dp
            ) {
                // Header
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.cyan.copy(alpha = 0.15f),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                            modifier = Modifier.size(40.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.QrCode2,
                                    contentDescription = null,
                                    tint = colors.cyan
                                )
                            }
                        }
                        Column {
                            Text(
                                text = "ماسح كرت الواي فاي",
                                color = colors.textPrimary,
                                fontSize = 15.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "امسح رمز الاستجابة السريعة لتعبئة الكرت تلقائياً",
                                color = colors.textMuted,
                                fontSize = 10.5.sp
                            )
                        }
                    }

                    CyberSubCard(
                        cornerRadius = 12.dp,
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(onClick = onDismiss)
                    ) {
                        Box(
                            modifier = Modifier.matchParentSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "إغلاق الماسح",
                                tint = colors.cyan
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                // CameraX Preview Box
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = Color(0xFF04070E),
                    border = BorderStroke(1.2.dp, colors.cyan.copy(alpha = 0.40f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(4f / 3f)
                ) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        if (hasCameraPermission) {
                            CameraXBarcodePreview(
                                barcodeScanner = barcodeScanner,
                                lifecycleOwner = lifecycleOwner,
                                onQrRawDetected = { raw ->
                                    if (!detectedOnce) {
                                        val parsed = HotspotLogic.parseVoucherFromQrPayload(raw)
                                        if (parsed != null) {
                                            detectedOnce = true
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                            onVoucherDetected(parsed)
                                            onDismiss()
                                        }
                                    }
                                }
                            )
                        } else {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.padding(20.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CameraAlt,
                                    contentDescription = null,
                                    tint = colors.cyan,
                                    modifier = Modifier.size(32.dp)
                                )
                                Text(
                                    text = "يرجى منح إذن الكاميرا للمسح المباشر أو اختيار صورة QR",
                                    color = Color(0xFFE2E8F0),
                                    fontSize = 11.5.sp,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }

                        // Reticle & Laser overlay
                        Canvas(modifier = Modifier.size(164.dp)) {
                            val w = size.width
                            val h = size.height
                            val c = 28f
                            val stroke = 5f
                            // Top-Right
                            drawLine(NitroPalette.NeonCyan, Offset(w - c, 0f), Offset(w, 0f), stroke, StrokeCap.Round)
                            drawLine(NitroPalette.NeonCyan, Offset(w, 0f), Offset(w, c), stroke, StrokeCap.Round)
                            // Top-Left
                            drawLine(NitroPalette.NitroGold, Offset(0f, 0f), Offset(c, 0f), stroke, StrokeCap.Round)
                            drawLine(NitroPalette.NitroGold, Offset(0f, 0f), Offset(0f, c), stroke, StrokeCap.Round)
                            // Bottom-Right
                            drawLine(NitroPalette.NitroGold, Offset(w - c, h), Offset(w, h), stroke, StrokeCap.Round)
                            drawLine(NitroPalette.NitroGold, Offset(w, h - c), Offset(w, h), stroke, StrokeCap.Round)
                            // Bottom-Left
                            drawLine(NitroPalette.NeonCyan, Offset(0f, h), Offset(c, h), stroke, StrokeCap.Round)
                            drawLine(NitroPalette.NeonCyan, Offset(0f, h - c), Offset(0f, h), stroke, StrokeCap.Round)

                            val ly = h * laserPos
                            drawLine(
                                color = NitroPalette.NeonCyan,
                                start = Offset(12f, ly),
                                end = Offset(w - 12f, ly),
                                strokeWidth = 4f,
                                cap = StrokeCap.Round
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                // Manual QR Payload Input
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = manualPayload,
                        onValueChange = {
                            manualPayload = it
                            errorText = null
                        },
                        singleLine = true,
                        placeholder = {
                            Text(
                                text = "أو الصق رابط QR / رقم الكرت هنا",
                                fontSize = 12.sp
                            )
                        },
                        shape = RoundedCornerShape(14.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = colors.cyan,
                            unfocusedBorderColor = colors.subCardBorder,
                            focusedTextColor = colors.textPrimary,
                            unfocusedTextColor = colors.textPrimary
                        ),
                        modifier = Modifier.weight(1f)
                    )

                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = colors.cyan.copy(alpha = 0.20f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.55f)),
                        modifier = Modifier
                            .defaultMinSize(minHeight = 52.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .clickable {
                                val parsed = HotspotLogic.parseVoucherFromQrPayload(manualPayload)
                                if (parsed == null) {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                                    errorText = "يرجى إدخال رمز كرت صالح (4 خانات فأكثر من الأرقام أو الحروف الإنجليزية)"
                                } else {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                    onVoucherDetected(parsed)
                                    onDismiss()
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 14.dp),
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.CheckCircle,
                                contentDescription = null,
                                tint = colors.cyan,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = "تعبئة",
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                        }
                    }
                }

                errorText?.takeIf { it.isNotBlank() }?.let { message ->
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = message,
                        color = colors.danger,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Scan QR From Gallery Image Action
                CyberSubCard(
                    cornerRadius = 14.dp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = 48.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .clickable {
                            galleryLauncher.launch("image/*")
                        }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp, horizontal = 12.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ImageSearch,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(17.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "مسح من صورة",
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalGetImage::class)
@Composable
private fun CameraXBarcodePreview(
    barcodeScanner: BarcodeScanner,
    lifecycleOwner: androidx.lifecycle.LifecycleOwner,
    onQrRawDetected: (String) -> Unit
) {
    val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
    var boundCameraProvider by remember { mutableStateOf<ProcessCameraProvider?>(null) }
    var isDisposed by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose {
            isDisposed = true
            runCatching { boundCameraProvider?.unbindAll() }
            boundCameraProvider = null
            cameraExecutor.shutdown()
        }
    }

    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            val previewView = PreviewView(ctx).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                scaleType = PreviewView.ScaleType.FILL_CENTER
            }

            val cameraProviderFuture: ListenableFuture<ProcessCameraProvider> =
                ProcessCameraProvider.getInstance(ctx)
            cameraProviderFuture.addListener(
                Runnable {
                    if (isDisposed || cameraExecutor.isShutdown) return@Runnable
                    val cameraProvider: ProcessCameraProvider =
                        runCatching { cameraProviderFuture.get() }.getOrNull()
                            ?: return@Runnable
                    boundCameraProvider = cameraProvider

                    val preview = Preview.Builder().build().also { useCase ->
                        useCase.setSurfaceProvider(previewView.surfaceProvider)
                    }

                    val imageAnalysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .build()

                    imageAnalysis.setAnalyzer(cameraExecutor) { imageProxy: ImageProxy ->
                        val mediaImage = imageProxy.image
                        if (mediaImage != null) {
                            val inputImage = InputImage.fromMediaImage(
                                mediaImage,
                                imageProxy.imageInfo.rotationDegrees
                            )
                            barcodeScanner.process(inputImage)
                                .addOnSuccessListener { barcodes ->
                                    val raw = barcodes.firstOrNull()?.rawValue
                                    if (!raw.isNullOrBlank()) {
                                        onQrRawDetected(raw)
                                    }
                                }
                                .addOnCompleteListener {
                                    imageProxy.close()
                                }
                        } else {
                            imageProxy.close()
                        }
                    }

                    runCatching {
                        cameraProvider.unbindAll()
                        cameraProvider.bindToLifecycle(
                            lifecycleOwner,
                            CameraSelector.DEFAULT_BACK_CAMERA,
                            preview,
                            imageAnalysis
                        )
                    }
                },
                ContextCompat.getMainExecutor(ctx)
            )
            previewView
        }
    )
}
