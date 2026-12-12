package com.nitro.hotspot.ui.components

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Chat
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.InfoSheetKind
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun UtilityActionGrid(
    whatsappNumber: String,
    phoneNumber: String,
    developerName: String,
    imageVisible: Boolean,
    sliderImages: List<String> = emptyList(),
    sliderHidden: Boolean,
    onToggleSlider: () -> Unit,
    onOpenSheet: (InfoSheetKind) -> Unit,
    onOpenQrScanner: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var activeSlideIdx by remember(sliderImages.size) { mutableIntStateOf(0) }
    val showSliderSection = imageVisible && sliderImages.isNotEmpty()

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (showSliderSection) {
            val safeIdx = activeSlideIdx.coerceIn(0, sliderImages.lastIndex)
            val currentSlideUrl = sliderImages[safeIdx]
            val slideBitmap by produceState<ImageBitmap?>(initialValue = null, key1 = currentSlideUrl) {
                value = withContext(Dispatchers.IO) {
                    runCatching {
                        if (currentSlideUrl.startsWith("data:image/", ignoreCase = true)) {
                            val commaIdx = currentSlideUrl.indexOf(',')
                            if (commaIdx > 0) {
                                val bytes = Base64.decode(currentSlideUrl.substring(commaIdx + 1), Base64.DEFAULT)
                                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                            } else {
                                null
                            }
                        } else {
                            val conn = (URL(currentSlideUrl).openConnection() as HttpURLConnection).apply {
                                connectTimeout = 8000
                                readTimeout = 8000
                            }
                            conn.inputStream.use { stream ->
                                BitmapFactory.decodeStream(stream)?.asImageBitmap()
                            }
                        }
                    }.getOrNull()
                }
            }

            CyberGlassCard(cornerRadius = 18.dp, contentPadding = 12.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "مساحة إعلانية (${sliderImages.size} صور)",
                        color = colors.textMuted,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.subCardFill,
                        border = BorderStroke(1.dp, colors.subCardBorder),
                        modifier = Modifier
                            .defaultMinSize(minHeight = 40.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onToggleSlider()
                            }
                    ) {
                        Text(
                            text = if (sliderHidden) "إظهار" else "إخفاء",
                            color = colors.cyan,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        )
                    }
                }
                if (!sliderHidden && slideBitmap != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Box(modifier = Modifier.fillMaxWidth()) {
                        Image(
                            bitmap = slideBitmap!!,
                            contentDescription = "صورة دعائية",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 210.dp)
                                .clip(RoundedCornerShape(12.dp))
                        )
                        if (sliderImages.size > 1) {
                            Surface(
                                shape = CircleShape,
                                color = Color(0xAA04070E),
                                modifier = Modifier
                                    .align(Alignment.CenterStart)
                                    .padding(6.dp)
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .clickable {
                                        activeSlideIdx = if (safeIdx == 0) sliderImages.lastIndex else safeIdx - 1
                                    }
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.ChevronRight,
                                        contentDescription = "الصورة السابقة",
                                        tint = Color.White
                                    )
                                }
                            }
                            Surface(
                                shape = CircleShape,
                                color = Color(0xAA04070E),
                                modifier = Modifier
                                    .align(Alignment.CenterEnd)
                                    .padding(6.dp)
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .clickable {
                                        activeSlideIdx = (safeIdx + 1) % sliderImages.size
                                    }
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.ChevronLeft,
                                        contentDescription = "الصورة التالية",
                                        tint = Color.White
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Primary 3-column actions: Sales Points | QR Scanner | Packages Price
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            PrimaryUtilityPill(
                label = "أماكن البيع",
                icon = Icons.Rounded.LocationOn,
                accentColor = colors.gold,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                    onOpenSheet(InfoSheetKind.SELL_POINT)
                },
                modifier = Modifier.weight(1f)
            )
            PrimaryUtilityPill(
                label = "QR CODE",
                icon = Icons.Rounded.QrCodeScanner,
                accentColor = colors.cyan,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                    onOpenQrScanner()
                },
                modifier = Modifier.weight(1f)
            )
            PrimaryUtilityPill(
                label = "أسعار الكروت",
                icon = Icons.Rounded.Sell,
                accentColor = colors.gold,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                    onOpenSheet(InfoSheetKind.PRICE)
                },
                modifier = Modifier.weight(1f)
            )
        }

        // Secondary 3-column support actions: Info | WhatsApp | Phone Call
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            SupportActionPill(
                label = "معلومات",
                icon = Icons.Rounded.Info,
                accentColor = colors.cyan,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                    onOpenSheet(InfoSheetKind.INFO)
                },
                modifier = Modifier.weight(1f)
            )
            SupportActionPill(
                label = "واتساب",
                icon = Icons.Rounded.Chat,
                accentColor = colors.emerald,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                    AndroidSystemBridge.openWhatsApp(context, whatsappNumber)
                },
                modifier = Modifier.weight(1f)
            )
            SupportActionPill(
                label = "اتصال",
                icon = Icons.Rounded.Call,
                accentColor = colors.gold,
                onClick = {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                    AndroidSystemBridge.openDialer(context, phoneNumber)
                },
                modifier = Modifier.weight(1f)
            )
        }

        CyberEngineerSignature(
            developerName = developerName,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
private fun PrimaryUtilityPill(
    label: String,
    icon: ImageVector,
    accentColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = colors.pillFill,
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.34f)),
        modifier = modifier
            .defaultMinSize(minHeight = 64.dp)
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 6.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accentColor,
                modifier = Modifier.size(20.dp)
            )
            Text(
                text = label,
                color = colors.textPrimary,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun SupportActionPill(
    label: String,
    icon: ImageVector,
    accentColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.pillFill,
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.30f)),
        modifier = modifier
            .defaultMinSize(minHeight = 48.dp)
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accentColor,
                modifier = Modifier.size(16.dp)
            )
            Spacer(modifier = Modifier.size(6.dp))
            Text(
                text = label,
                color = colors.textSecondary,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
