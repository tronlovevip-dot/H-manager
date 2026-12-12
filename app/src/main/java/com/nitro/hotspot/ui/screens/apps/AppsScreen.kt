package com.nitro.hotspot.ui.screens.apps

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.SignalCellularAlt
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.NitroAppIconType
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.viewmodel.AppsViewModel

@Composable
fun AppsScreen(
    viewModel: AppsViewModel,
    onBackToPortal: () -> Unit
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val config = state.config

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            // Pure Black #000000 top header with dead-center frameless emblem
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
                        text = "تطبيقات شبكة نيترو",
                        color = Color(0xFFF0F7FF),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.align(Alignment.CenterStart)
                    )

                    NitroCyberEmblem(
                        siteName = config.siteName,
                        modifier = Modifier.align(Alignment.Center),
                        width = 118.dp,
                        height = 48.dp
                    )

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0x14FFFFFF),
                        border = BorderStroke(1.dp, NitroPalette.NeonCyan.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .align(Alignment.CenterEnd)
                            .defaultMinSize(minHeight = 44.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onBackToPortal()
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Wifi,
                                contentDescription = null,
                                tint = NitroPalette.NeonCyan,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = "رجوع",
                                color = NitroPalette.NeonCyan,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Icon(
                                imageVector = Icons.Rounded.ArrowBack,
                                contentDescription = null,
                                tint = NitroPalette.NeonCyan,
                                modifier = Modifier.size(15.dp)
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
                        .widthIn(max = 680.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    // Developer Monolith Card
                    CyberGlassCard(cornerRadius = 22.dp, contentPadding = 18.dp) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                            verticalAlignment = Alignment.Top
                        ) {
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = colors.cyan.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.40f)),
                                modifier = Modifier.size(54.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.WorkspacePremium,
                                        contentDescription = null,
                                        tint = colors.cyan,
                                        modifier = Modifier.size(28.dp)
                                    )
                                }
                            }
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Text(
                                    text = "تم تطويرهم بواسطة",
                                    color = colors.textMuted,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = config.developerArabicName,
                                    color = colors.cyan,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Black
                                )
                                Text(
                                    text = "برمجة الشبكات · تطوير البرمجيات · أمن سيبراني · HTML/CSS · Kotlin · مصمم CGI · مهندس مونتاج",
                                    color = colors.textSecondary,
                                    fontSize = 12.sp,
                                    lineHeight = 18.sp
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CheckCircle,
                                    contentDescription = null,
                                    tint = colors.cyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "حاصل على شهادة بكالوريوس في الشبكات",
                                    color = colors.textPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CheckCircle,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "حاصل على شهادة MTCNA",
                                    color = colors.textPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    // Companion Apps List (Auto-hidden unless valid cloud HTTPS APK URL exists)
                    val availableApps = config.apps.filter {
                        it.apkFile.trim().startsWith("https://", ignoreCase = true)
                    }
                    if (availableApps.isEmpty()) {
                        CyberGlassCard(cornerRadius = 22.dp, contentPadding = 18.dp) {
                            Column(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = "لا توجد تطبيقات مرفوعة حالياً على السحابة",
                                    color = colors.textPrimary,
                                    fontSize = 14.5.sp,
                                    fontWeight = FontWeight.Black,
                                    textAlign = TextAlign.Center
                                )
                                Text(
                                    text = "ستظهر روابط التحميل تلقائياً فور رفع التطبيقات من لوحة الإدارة.",
                                    color = colors.textMuted,
                                    fontSize = 12.sp,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    } else {
                        availableApps.forEach { app ->
                            val (appIcon, iconColor) = when (app.icon) {
                                NitroAppIconType.SIGNAL -> Icons.Rounded.SignalCellularAlt to colors.cyan
                                NitroAppIconType.TV -> Icons.Rounded.LiveTv to colors.gold
                                NitroAppIconType.SHIELD -> Icons.Rounded.Security to NitroPalette.VioletShield
                            }

                            CyberGlassCard(cornerRadius = 22.dp, contentPadding = 18.dp) {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(18.dp),
                                        color = iconColor.copy(alpha = 0.14f),
                                        border = BorderStroke(1.dp, iconColor.copy(alpha = 0.40f)),
                                        modifier = Modifier.size(72.dp)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                imageVector = appIcon,
                                                contentDescription = null,
                                                tint = iconColor,
                                                modifier = Modifier.size(36.dp)
                                            )
                                        }
                                    }

                                    Text(
                                        text = app.name,
                                        color = colors.textPrimary,
                                        fontSize = 19.sp,
                                        fontWeight = FontWeight.Black
                                    )

                                    Text(
                                        text = app.description,
                                        color = colors.textSecondary,
                                        fontSize = 13.sp,
                                        lineHeight = 20.sp,
                                        textAlign = TextAlign.Center
                                    )

                                    Surface(
                                        shape = RoundedCornerShape(14.dp),
                                        color = colors.cyan.copy(alpha = 0.20f),
                                        border = BorderStroke(1.2.dp, colors.cyan.copy(alpha = 0.55f)),
                                        modifier = Modifier
                                            .defaultMinSize(minWidth = 148.dp, minHeight = 48.dp)
                                            .clip(RoundedCornerShape(14.dp))
                                            .clickable {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                                                AndroidSystemBridge.openExternalUrl(context, app.apkFile)
                                            }
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp),
                                            horizontalArrangement = Arrangement.Center,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Download,
                                                contentDescription = null,
                                                tint = colors.textPrimary,
                                                modifier = Modifier.size(18.dp)
                                            )
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Text(
                                                text = "تنزيل",
                                                color = colors.textPrimary,
                                                fontSize = 13.5.sp,
                                                fontWeight = FontWeight.ExtraBold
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
    }
}
