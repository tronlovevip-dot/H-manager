package com.nitro.hotspot.ui.screens.profile

import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.Insights
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Wallet
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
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
import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.data.model.ClientSyncReport
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.ThemeMode
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

internal data class CyberAvatarPreset(
    val id: String,
    val label: String,
    val icon: ImageVector,
    val accentHex: Long
)

internal val avatarPresets = listOf(
    CyberAvatarPreset("preset:bolt", "برق نيترو", Icons.Rounded.Bolt, 0xFF00F0FF),
    CyberAvatarPreset("preset:shield", "درع 5G", Icons.Rounded.Shield, 0xFF10B981),
    CyberAvatarPreset("preset:rocket", "صاروخ", Icons.Rounded.RocketLaunch, 0xFFF5B041),
    CyberAvatarPreset("preset:star", "نجم النخبة", Icons.Rounded.AutoAwesome, 0xFF8B5CF6),
    CyberAvatarPreset("preset:cyber", "مستخدم برو", Icons.Rounded.Person, 0xFF38BDF8),
    CyberAvatarPreset("preset:vip", "شارة VIP", Icons.Rounded.VerifiedUser, 0xFFEC4899)
)

@Composable
fun ProfileScreen(
    siteName: String,
    userProfile: UserProfile?,
    fallbackEmail: String,
    isVerifiedAdmin: Boolean = false,
    themeMode: ThemeMode,
    syncReport: ClientSyncReport = ClientSyncReport(),
    isManualSyncing: Boolean = false,
    smartAlertConfig: SmartAlertConfig = SmartAlertConfig(),
    isSubmittingProfile: Boolean = false,
    customerGifts: List<UserMyPrizeRecord> = emptyList(),
    visibleGiftsCount: Int = 0,
    onRefreshGifts: () -> Unit = {},
    onSoftDeleteGift: (String) -> Unit = {},
    onToggleTheme: () -> Unit,
    onOpenUsageAnalytics: () -> Unit,
    onOpenVoucherVault: () -> Unit,
    onOpenApps: () -> Unit,
    onUpdateProfile: (String, String, String, (Boolean, String) -> Unit) -> Unit = { _, _, _, cb -> cb(true, "") },
    onChangePassword: (String, String, (Boolean, String) -> Unit) -> Unit = { _, _, cb -> cb(true, "") },
    onManualSync: () -> Unit = {},
    onSaveSmartAlerts: (SmartAlertConfig) -> Unit = {},
    onVoucherLogout: () -> Unit = {},
    onSignOut: () -> Unit,
    onOpenAdminMenu: (() -> Unit)? = null,
    adminMenuContent: (@Composable () -> Unit)? = null
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val timeFmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    var showEditProfileDialog by remember { mutableStateOf(false) }
    var showChangePasswordDialog by remember { mutableStateOf(false) }
    var showAvatarStudioDialog by remember { mutableStateOf(false) }
    var showGiftBoxDialog by remember { mutableStateOf(false) }
    var profileFeedback by remember { mutableStateOf<String?>(null) }

    val imagePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri != null) {
            val encoded = compressUriToBase64Avatar(context, uri)
            if (encoded != null) {
                val currentName = userProfile?.fullName.orEmpty().ifBlank { "مشترك نيترو" }
                val currentPhone = userProfile?.phone.orEmpty()
                onUpdateProfile(currentName, currentPhone, encoded) { ok, msg ->
                    profileFeedback = msg.ifBlank { if (ok) "تم تحديث صورة الحساب" else "تعذر تحديث الصورة" }
                    showAvatarStudioDialog = false
                }
            } else {
                profileFeedback = "تعذر ضغط الصورة المختارة، جرب صورة أصغر حجماً"
            }
        }
    }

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
                        text = "حسابي",
                        color = Color(0xFFF0F7FF),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Black,
                        modifier = Modifier.align(Alignment.CenterStart)
                    )

                    NitroCyberEmblem(
                        siteName = siteName,
                        modifier = Modifier.align(Alignment.Center),
                        width = 114.dp,
                        height = 46.dp
                    )

                    Box(modifier = Modifier.align(Alignment.CenterEnd)) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = Color(0x14FFFFFF),
                            border = BorderStroke(
                                1.dp,
                                (if (isVerifiedAdmin) colors.gold else colors.emerald).copy(alpha = 0.50f)
                            ),
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .then(
                                    if (isVerifiedAdmin && onOpenAdminMenu != null) {
                                        Modifier.clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            onOpenAdminMenu()
                                        }
                                    } else {
                                        Modifier
                                    }
                                )
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (isVerifiedAdmin) Icons.Rounded.AdminPanelSettings else Icons.Rounded.VerifiedUser,
                                    contentDescription = null,
                                    tint = if (isVerifiedAdmin) colors.gold else colors.emerald,
                                    modifier = Modifier.size(13.dp)
                                )
                                Text(
                                    text = if (isVerifiedAdmin) "MT • الإدارة" else "موثّق",
                                    color = if (isVerifiedAdmin) colors.gold else colors.emerald,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                        if (isVerifiedAdmin) {
                            adminMenuContent?.invoke()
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
                        .widthIn(max = 560.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    if (!profileFeedback.isNullOrBlank()) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.cyan.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { profileFeedback = null }
                        ) {
                            Text(
                                text = profileFeedback.orEmpty(),
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    // Top Subscriber Identity + Edit Controls + Avatar Studio
                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 18.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(64.dp)
                                    .clip(CircleShape)
                                    .clickable {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        showAvatarStudioDialog = true
                                    }
                            ) {
                                ProfileAvatarView(
                                    avatarData = userProfile?.avatarData.orEmpty(),
                                    fullName = userProfile?.fullName.orEmpty(),
                                    accentCyan = colors.cyan,
                                    modifier = Modifier.fillMaxSize()
                                )
                                Surface(
                                    shape = CircleShape,
                                    color = NitroPalette.PureBlack,
                                    border = BorderStroke(1.dp, colors.gold),
                                    modifier = Modifier
                                        .size(22.dp)
                                        .align(Alignment.BottomEnd)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.CameraAlt,
                                            contentDescription = "تعديل الصورة",
                                            tint = colors.gold,
                                            modifier = Modifier.size(12.dp)
                                        )
                                    }
                                }
                            }

                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Text(
                                    text = userProfile?.fullName?.ifBlank { "مشترك NITRO" } ?: "مشترك NITRO",
                                    color = colors.textPrimary,
                                    fontSize = 17.sp,
                                    fontWeight = FontWeight.Black,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = if (isVerifiedAdmin) "حساب المدير العام MT" else "حساب عميل شبكة $siteName 5G-NET",
                                    color = colors.gold,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.divider)
                        Spacer(modifier = Modifier.height(12.dp))

                        ProfileInfoRow(
                            icon = Icons.Rounded.PhoneAndroid,
                            label = "رقم يمن موبايل",
                            value = userProfile?.phone?.ifBlank { "—" } ?: "—",
                            accent = colors.gold,
                            isMonospace = true
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        ProfileInfoRow(
                            icon = Icons.Rounded.Email,
                            label = "البريد الإلكتروني",
                            value = userProfile?.email?.ifBlank { fallbackEmail } ?: fallbackEmail.ifBlank { "—" },
                            accent = colors.cyan,
                            isMonospace = true
                        )

                        Spacer(modifier = Modifier.height(12.dp))

                        // Account Management Buttons: Edit Profile | Change Password | Avatar Studio
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            SmallProfilePillButton(
                                label = "تعديل البيانات",
                                icon = Icons.Rounded.Edit,
                                accent = colors.cyan,
                                onClick = { showEditProfileDialog = true },
                                modifier = Modifier.weight(1f)
                            )
                            SmallProfilePillButton(
                                label = "كلمة السر",
                                icon = Icons.Rounded.Key,
                                accent = colors.gold,
                                onClick = { showChangePasswordDialog = true },
                                modifier = Modifier.weight(1f)
                            )
                            SmallProfilePillButton(
                                label = "الصورة",
                                icon = Icons.Rounded.AutoAwesome,
                                accent = colors.emerald,
                                onClick = { showAvatarStudioDialog = true },
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }

                    if (!isVerifiedAdmin) {
                        // Hybrid Sync Report Card ("مزامنة بياناتي")
                        CyberGlassCard(
                            cornerRadius = 20.dp,
                            borderColor = (if (syncReport.latestStatus.isError) colors.danger else colors.emerald).copy(alpha = 0.45f),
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
                                    imageVector = Icons.Rounded.CloudDone,
                                    contentDescription = null,
                                    tint = if (syncReport.isOnline) colors.emerald else colors.gold,
                                    modifier = Modifier.size(20.dp)
                                )
                                Column {
                                    Text(
                                        text = "مزامنة بياناتي مع الإدارة",
                                        color = colors.textPrimary,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                    Text(
                                        text = syncReport.latestStatus.labelAr,
                                        color = if (syncReport.latestStatus.isError) colors.danger else colors.cyan,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.cyan.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.5f)),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable(enabled = !isManualSyncing) {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        onManualSync()
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    if (isManualSyncing) {
                                        CircularProgressIndicator(color = colors.cyan, strokeWidth = 2.dp, modifier = Modifier.size(14.dp))
                                    } else {
                                        Icon(Icons.Rounded.Sync, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(14.dp))
                                    }
                                    Text("مزامنة الآن", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "معلّق: ${syncReport.pendingCount} • مُرسل: ${syncReport.sentCount} • مُستلم: ${syncReport.receivedCount} • آخر مزامنة: ${syncReport.lastSyncedAtMillis?.let { timeFmt.format(Date(it)) } ?: "—"}",
                            color = colors.textMuted,
                            fontSize = 10.sp
                        )
                    }

                    // Customer Gift Box Entry Card ("الهدايا")
                    CyberGlassCard(
                        cornerRadius = 22.dp,
                        borderColor = colors.gold.copy(alpha = 0.60f),
                        contentPadding = 14.dp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(22.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onRefreshGifts()
                                showGiftBoxDialog = true
                            }
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.weight(1f)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = colors.gold.copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.50f)),
                                    modifier = Modifier.size(44.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.CardGiftcard,
                                            contentDescription = "الهدايا",
                                            tint = colors.gold,
                                            modifier = Modifier.size(22.dp)
                                        )
                                    }
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = "الهدايا",
                                        color = colors.textPrimary,
                                        fontSize = 14.5.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                    Text(
                                        text = "أكواد الجوائز المحفوظة من بطائق نيترو",
                                        color = colors.textMuted,
                                        fontSize = 11.sp
                                    )
                                }
                            }

                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = colors.gold.copy(alpha = 0.18f),
                                border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.55f))
                            ) {
                                Text(
                                    text = "$visibleGiftsCount",
                                    color = colors.gold,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Black,
                                    fontFamily = FontFamily.Monospace,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

                    // Quick Modules Navigation (Strictly hides admin tiles unless isVerifiedAdmin == true)
                    CyberGlassCard(cornerRadius = 22.dp, contentPadding = 14.dp) {
                        Text(
                            text = "أدوات الشبكة والحساب",
                            color = colors.textPrimary,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Black
                        )
                        Spacer(modifier = Modifier.height(10.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            ProfileActionTile(
                                title = "تحليلات الاستهلاك",
                                subtitle = "يومي • أسبوعي • شهري",
                                icon = Icons.Rounded.Insights,
                                accent = colors.cyan,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenUsageAnalytics()
                                },
                                modifier = Modifier.weight(1f)
                            )
                            ProfileActionTile(
                                title = "خزنة الكروت",
                                subtitle = "الكروت وكروت WIN",
                                icon = Icons.Rounded.Wallet,
                                accent = colors.gold,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenVoucherVault()
                                },
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            ProfileActionTile(
                                title = "الاستراحة والتطبيقات",
                                subtitle = "تطبيقات الشبكة المحلية",
                                icon = Icons.Rounded.LocalCafe,
                                accent = colors.emerald,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenApps()
                                },
                                modifier = Modifier.weight(1f)
                            )
                                Spacer(modifier = Modifier.weight(1f))
                            }
                        }
                    }

                    // Standalone Super Admin MT Card (strictly informational; navigation via horizontal bottom bar)
                    if (isVerifiedAdmin) {
                        CyberGlassCard(
                            cornerRadius = 22.dp,
                            borderColor = colors.gold.copy(alpha = 0.55f),
                            contentPadding = 14.dp
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AdminPanelSettings,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(22.dp)
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "الإدارة العليا MT",
                                        color = colors.gold,
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                    Text(
                                        text = "للوصول إلى العملاء والفائزين والجوائز والدعم والإعلانات والقاعدة استخدم القائمة السفلية الأفقية.",
                                        color = colors.textMuted,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }
                    }

                    // Theme Toggle Card
                    CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (themeMode == ThemeMode.DARK) Icons.Rounded.DarkMode else Icons.Rounded.LightMode,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(20.dp)
                                )
                                Column {
                                    Text("مظهر التطبيق", color = colors.textPrimary, fontSize = 13.5.sp, fontWeight = FontWeight.ExtraBold)
                                    Text(
                                        text = if (themeMode == ThemeMode.DARK) "الوضع الليلي العميق (Obsidian)" else "الوضع النهاري الساطع",
                                        color = colors.textMuted,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                            Switch(
                                checked = themeMode == ThemeMode.DARK,
                                onCheckedChange = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onToggleTheme()
                                },
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = Color.White,
                                    checkedTrackColor = colors.cyan,
                                    uncheckedThumbColor = Color.White,
                                    uncheckedTrackColor = colors.trackBg
                                )
                            )
                        }
                    }

                    if (!isVerifiedAdmin) {
                        // Bottom Section: Specialized Smart Alerts Card (Quota %, Time Warning, App Spike, Sound)
                        SpecializedAlertsCard(
                            config = smartAlertConfig,
                            onSave = onSaveSmartAlerts
                        )

                        // Voucher Logout Button (moved to bottom of ProfileScreen)
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = colors.gold.copy(alpha = 0.14f),
                            border = BorderStroke(1.2.dp, colors.gold.copy(alpha = 0.55f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 50.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                                    onVoucherLogout()
                                    profileFeedback = "تم إرسال طلب تسجيل الخروج من كرت الشبكة"
                                }
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.WifiOff,
                                    contentDescription = "تسجيل الخروج من الكرت",
                                    tint = colors.gold,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = "تسجيل الخروج من الكرت",
                                    color = colors.gold,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    }

                    // Account Sign Out Button
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = colors.danger.copy(alpha = 0.14f),
                        border = BorderStroke(1.2.dp, colors.danger.copy(alpha = 0.50f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = 52.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                                onSignOut()
                            }
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Logout,
                                contentDescription = "تسجيل الخروج",
                                tint = colors.danger,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "تسجيل الخروج من الحساب",
                                color = colors.danger,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }
                }
            }
        }
    }

    if (showEditProfileDialog) {
        EditProfileDialog(
            initialName = userProfile?.fullName.orEmpty(),
            initialPhone = userProfile?.phone.orEmpty(),
            isAdminNameLocked = isVerifiedAdmin,
            isSubmitting = isSubmittingProfile,
            onDismiss = { showEditProfileDialog = false },
            onSave = { nextName, nextPhone ->
                onUpdateProfile(nextName, nextPhone, userProfile?.avatarData.orEmpty()) { ok, msg ->
                    profileFeedback = msg.ifBlank { if (ok) "تم تحديث البيانات" else "فشل التحديث" }
                    if (ok) showEditProfileDialog = false
                }
            }
        )
    }

    if (showChangePasswordDialog) {
        ChangePasswordDialog(
            isSubmitting = isSubmittingProfile,
            onDismiss = { showChangePasswordDialog = false },
            onSubmit = { currPw, newPw ->
                onChangePassword(currPw, newPw) { ok, msg ->
                    profileFeedback = msg.ifBlank { if (ok) "تم تغيير كلمة المرور" else "تعذر التحديث" }
                    if (ok) showChangePasswordDialog = false
                }
            }
        )
    }

    if (showAvatarStudioDialog) {
        AvatarStudioDialog(
            currentAvatarData = userProfile?.avatarData.orEmpty(),
            isSubmitting = isSubmittingProfile,
            onPickGalleryPhoto = { imagePickerLauncher.launch("image/*") },
            onSelectPreset = { presetId ->
                val currentName = userProfile?.fullName.orEmpty().ifBlank { "مشترك نيترو" }
                val currentPhone = userProfile?.phone.orEmpty()
                onUpdateProfile(currentName, currentPhone, presetId) { ok, msg ->
                    profileFeedback = msg.ifBlank { if (ok) "تم اختيار الصورة الرمزية" else "تعذر الحفظ" }
                    if (ok) showAvatarStudioDialog = false
                }
            },
            onDismiss = { showAvatarStudioDialog = false }
        )
    }

    if (showGiftBoxDialog && !isVerifiedAdmin) {
        GiftBoxModalDialog(
            gifts = customerGifts,
            onRefresh = onRefreshGifts,
            onSoftDelete = onSoftDeleteGift,
            onDismiss = { showGiftBoxDialog = false }
        )
    }
}

@Composable
private fun ProfileAvatarView(
    avatarData: String,
    fullName: String,
    accentCyan: Color,
    modifier: Modifier = Modifier
) {
    val decodedBitmap = remember(avatarData) {
        if (avatarData.startsWith("data:image")) {
            val comma = avatarData.indexOf(',')
            val b64 = if (comma >= 0) avatarData.substring(comma + 1) else avatarData
            runCatching {
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }.getOrNull()
        } else {
            null
        }
    }
    val preset = avatarPresets.firstOrNull { it.id == avatarData }

    Surface(
        shape = CircleShape,
        color = (preset?.let { Color(it.accentHex) } ?: accentCyan).copy(alpha = 0.16f),
        border = BorderStroke(1.5.dp, (preset?.let { Color(it.accentHex) } ?: accentCyan).copy(alpha = 0.65f)),
        modifier = modifier
    ) {
        Box(contentAlignment = Alignment.Center) {
            when {
                decodedBitmap != null -> Image(
                    bitmap = decodedBitmap,
                    contentDescription = fullName,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize().clip(CircleShape)
                )
                preset != null -> Icon(
                    imageVector = preset.icon,
                    contentDescription = preset.label,
                    tint = Color(preset.accentHex),
                    modifier = Modifier.size(30.dp)
                )
                else -> Icon(
                    imageVector = Icons.Rounded.Person,
                    contentDescription = null,
                    tint = accentCyan,
                    modifier = Modifier.size(30.dp)
                )
            }
        }
    }
}

@Composable
private fun SmallProfilePillButton(
    label: String,
    icon: ImageVector,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = accent.copy(alpha = 0.13f),
        border = BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
        modifier = modifier
            .defaultMinSize(minHeight = 38.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(imageVector = icon, contentDescription = null, tint = accent, modifier = Modifier.size(13.dp))
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = label,
                color = accent,
                fontSize = 10.sp,
                fontWeight = FontWeight.ExtraBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun SpecializedAlertsCard(
    config: SmartAlertConfig,
    onSave: (SmartAlertConfig) -> Unit
) {
    val colors = LocalNitroColors.current
    CyberGlassCard(
        cornerRadius = 22.dp,
        borderColor = colors.cyan.copy(alpha = 0.40f),
        contentPadding = 16.dp
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.NotificationsActive, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(20.dp))
                    Column {
                        Text("التنبيهات المتخصصة للكرت", color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Black)
                        Text("نسبة المتبقي • الوقت • التطبيقات • الصوت", color = colors.textMuted, fontSize = 10.5.sp)
                    }
                }
                Switch(
                    checked = config.enabled,
                    onCheckedChange = { onSave(config.copy(enabled = it)) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.cyan)
                )
            }

            HorizontalDivider(color = colors.divider)

            // Remaining Voucher Quota % Threshold Slider
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("تنبيه عند انخفاض رصيد الكرت المتبقي إلى:", color = colors.textSecondary, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                Text("${config.quotaWarningPercent}%", color = colors.gold, fontSize = 12.5.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Monospace)
            }
            Slider(
                value = config.quotaWarningPercent.toFloat(),
                onValueChange = { next ->
                    onSave(config.copy(quotaWarningPercent = next.roundToInt().coerceIn(5, 80)))
                },
                valueRange = 5f..80f,
                steps = 14,
                colors = SliderDefaults.colors(thumbColor = colors.gold, activeTrackColor = colors.gold)
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(10, 15, 20, 30, 50).forEach { pct ->
                    val selected = config.quotaWarningPercent == pct
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) colors.gold.copy(alpha = 0.22f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (selected) colors.gold else colors.subCardBorder),
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable {
                            onSave(config.copy(quotaWarningPercent = pct))
                        }
                    ) {
                        Text("$pct%", color = if (selected) colors.gold else colors.textMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 6.dp))
                    }
                }
            }

            // Time Warning Toggle & Minutes
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("تنبيه انتهاء وقت الجلسة", color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Text("التنبيه قبل انتهاء الوقت بـ ${config.timeWarningMinutes} دقيقة", color = colors.textMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = config.timeAlertEnabled,
                    onCheckedChange = { onSave(config.copy(timeAlertEnabled = it)) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.emerald)
                )
            }
            if (config.timeAlertEnabled) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(10, 15, 30, 60).forEach { mins ->
                        val selected = config.timeWarningMinutes == mins
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = if (selected) colors.emerald.copy(alpha = 0.20f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (selected) colors.emerald else colors.subCardBorder),
                            modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable {
                                onSave(config.copy(timeWarningMinutes = mins))
                            }
                        ) {
                            Text("$mins د", color = if (selected) colors.emerald else colors.textMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 6.dp))
                        }
                    }
                }
            }

            // App Consumption Spike Threshold
            Text("حد تنبيه استهلاك التطبيقات السريع:", color = colors.textSecondary, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(100.0, 250.0, 500.0, 1024.0).forEach { mb ->
                    val selected = abs(config.thresholdMb - mb) < 1.0
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (selected) colors.cyan else colors.subCardBorder),
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable {
                            onSave(config.copy(thresholdMb = mb))
                        }
                    ) {
                        Text("${mb.toInt()} MB", color = if (selected) colors.cyan else colors.textMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 6.dp))
                    }
                }
            }

            // Sound Alerts Toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.VolumeUp, contentDescription = null, tint = colors.gold, modifier = Modifier.size(18.dp))
                    Text("تشغيل التنبيهات الصوتية HUD", color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Switch(
                    checked = config.soundAlertsEnabled,
                    onCheckedChange = { onSave(config.copy(soundAlertsEnabled = it)) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.gold)
                )
            }
        }
    }
}

@Composable
private fun ProfileInfoRow(
    icon: ImageVector,
    label: String,
    value: String,
    accent: Color,
    isMonospace: Boolean
) {
    val colors = LocalNitroColors.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(imageVector = icon, contentDescription = null, tint = accent, modifier = Modifier.size(17.dp))
            Text(text = label, color = colors.textMuted, fontSize = 12.sp)
        }
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Text(
                text = value,
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = if (isMonospace) FontFamily.Monospace else FontFamily.Default,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ProfileActionTile(
    title: String,
    subtitle: String,
    icon: ImageVector,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = colors.subCardFill,
        border = BorderStroke(1.dp, accent.copy(alpha = 0.40f)),
        modifier = modifier
            .defaultMinSize(minHeight = 90.dp)
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(imageVector = icon, contentDescription = null, tint = accent, modifier = Modifier.size(22.dp))
            Text(
                text = title,
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.ExtraBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = subtitle,
                color = colors.textMuted,
                fontSize = 10.5.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
