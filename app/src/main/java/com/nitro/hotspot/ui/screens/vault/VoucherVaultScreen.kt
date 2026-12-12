package com.nitro.hotspot.ui.screens.vault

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
import androidx.compose.material.icons.rounded.AddCard
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.BookmarkAdded
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.VaultVoucher
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.screens.auth.NitroAuthFeedbackBanner
import com.nitro.hotspot.ui.screens.auth.NitroAuthPrimaryButton
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.viewmodel.VoucherVaultViewModel

@Composable
fun VoucherVaultScreen(
    viewModel: VoucherVaultViewModel,
    onBack: () -> Unit
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            // Pure Black #000000 header with dead-center emblem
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
                        text = "خزنة الكروت",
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
                        border = BorderStroke(1.dp, NitroPalette.NeonCyan.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .align(Alignment.CenterEnd)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onBack()
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 9.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "رجوع",
                                color = NitroPalette.NeonCyan,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Icon(
                                imageVector = Icons.Rounded.ArrowBack,
                                contentDescription = "رجوع",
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
                        .widthIn(max = 580.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    NitroAuthFeedbackBanner(
                        message = state.errorMessage,
                        isError = true,
                        onDismiss = viewModel::dismissBanner
                    )
                    NitroAuthFeedbackBanner(
                        message = state.feedbackMessage,
                        isError = false,
                        onDismiss = viewModel::dismissBanner
                    )

                    // Connected Voucher One-Tap Save Card
                    if (state.activeConnectedVoucher.isNotBlank()) {
                        CyberGlassCard(
                            cornerRadius = 20.dp,
                            borderColor = colors.emerald.copy(alpha = 0.45f),
                            contentPadding = 14.dp
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(2.dp)
                                ) {
                                    Text(
                                        text = "الكرت المتصل حالياً",
                                        color = colors.emerald,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                        Text(
                                            text = state.activeConnectedVoucher,
                                            color = colors.textPrimary,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }

                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = colors.emerald.copy(alpha = 0.18f),
                                    border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.50f)),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                            viewModel.saveConnectedVoucher()
                                        }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.Save,
                                            contentDescription = null,
                                            tint = colors.emerald,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Text(
                                            text = "حفظ بالخزنة",
                                            color = colors.emerald,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Add Voucher Manually
                    GlassDockContainer(cornerRadius = 24.dp, contentPadding = 16.dp) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AddCard,
                                contentDescription = null,
                                tint = colors.gold,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "حفظ كرت جديد (يتم تمييز كروت WIN تلقائياً)",
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.pillFill,
                            border = BorderStroke(1.dp, colors.pillBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            OutlinedTextField(
                                value = state.manualVoucherInput,
                                onValueChange = viewModel::onManualVoucherChange,
                                singleLine = true,
                                label = { Text("رقم الكرت أو كود الهدية WIN...", fontSize = 12.sp) },
                                leadingIcon = {
                                    Icon(
                                        imageVector = Icons.Rounded.CreditCard,
                                        contentDescription = null,
                                        tint = colors.cyan,
                                        modifier = Modifier.size(18.dp)
                                    )
                                },
                                textStyle = TextStyle(
                                    color = colors.textPrimary,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp
                                ),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = Color.Transparent,
                                    unfocusedBorderColor = Color.Transparent,
                                    focusedLabelColor = colors.cyan,
                                    unfocusedLabelColor = colors.textMuted,
                                    cursorColor = colors.cyan
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))

                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.pillFill,
                            border = BorderStroke(1.dp, colors.pillBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            OutlinedTextField(
                                value = state.manualNoteInput,
                                onValueChange = viewModel::onManualNoteChange,
                                singleLine = true,
                                label = { Text("ملاحظة اختيارية (مثلاً: باقة 1000)", fontSize = 12.sp) },
                                textStyle = TextStyle(
                                    color = colors.textPrimary,
                                    fontSize = 13.5.sp
                                ),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = Color.Transparent,
                                    unfocusedBorderColor = Color.Transparent,
                                    focusedLabelColor = colors.cyan,
                                    unfocusedLabelColor = colors.textMuted,
                                    cursorColor = colors.cyan
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        NitroAuthPrimaryButton(
                            text = "حفظ الكرت في الخزنة السحابية",
                            icon = Icons.Rounded.BookmarkAdded,
                            isLoading = state.isSaving,
                            accent = colors.gold,
                            onClick = viewModel::saveManualVoucher
                        )

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.divider)
                        Spacer(modifier = Modifier.height(12.dp))

                        Text(
                            text = "الكروت المحفوظة (${state.vouchers.size})",
                            color = colors.textPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Black
                        )

                        Spacer(modifier = Modifier.height(10.dp))

                        if (state.vouchers.isEmpty()) {
                            CyberSubCard(cornerRadius = 14.dp, modifier = Modifier.fillMaxWidth()) {
                                Text(
                                    text = "الخزنة فارغة حالياً. أي كرت متصل تحفظه أو كرت هدية يبدأ بـ WIN سيظهر هنا متزامناً مع حسابك.",
                                    color = colors.textMuted,
                                    fontSize = 12.sp,
                                    textAlign = TextAlign.Center,
                                    lineHeight = 18.sp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(16.dp)
                                )
                            }
                        } else {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                state.vouchers.forEach { voucher ->
                                    VaultVoucherCard(
                                        voucher = voucher,
                                        onCopy = {
                                            val ok = AndroidSystemBridge.copyToClipboard(
                                                context,
                                                "NITRO Voucher",
                                                voucher.voucherCode
                                            )
                                            if (ok) {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                                viewModel.notifyCopied(voucher.voucherCode)
                                            }
                                        },
                                        onToggleStatus = {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.cycleStatus(voucher.id, voucher.status)
                                        },
                                        onDelete = {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.deleteVoucher(voucher.id)
                                        }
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

@Composable
private fun VaultVoucherCard(
    voucher: VaultVoucher,
    onCopy: () -> Unit,
    onToggleStatus: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = LocalNitroColors.current
    val statusColor = when (voucher.status) {
        VaultVoucherStatus.ACTIVE -> colors.emerald
        VaultVoucherStatus.SAVED -> colors.cyan
        VaultVoucherStatus.EXHAUSTED -> colors.danger
    }
    val borderTint = if (voucher.isGiftWin) {
        colors.gold.copy(alpha = 0.65f)
    } else {
        colors.cyberCardBorder
    }

    CyberGlassCard(
        cornerRadius = 18.dp,
        borderColor = borderTint,
        contentPadding = 12.dp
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
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (voucher.isGiftWin) {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = colors.gold.copy(alpha = 0.20f),
                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.55f))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                horizontalArrangement = Arrangement.spacedBy(3.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CardGiftcard,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier.size(12.dp)
                                )
                                Text(
                                    text = "هدية WIN",
                                    color = colors.gold,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    } else {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = colors.cyan.copy(alpha = 0.14f)
                        ) {
                            Text(
                                text = voucher.source.arabicLabel,
                                color = colors.cyan,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }

                    // Tappable Status Badge
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = statusColor.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, statusColor.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onToggleStatus)
                    ) {
                        Text(
                            text = voucher.status.arabicLabel,
                            color = statusColor,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                        )
                    }
                }

                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Text(
                        text = voucher.voucherCode,
                        color = colors.textPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.Monospace,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                if (voucher.notes.isNotBlank() || voucher.remainBytes > 0L) {
                    val infoLine = buildString {
                        if (voucher.remainBytes > 0L) {
                            append("متبقي: ${HotspotLogic.toArabicBytes(voucher.remainBytes)}")
                        }
                        if (voucher.notes.isNotBlank()) {
                            if (isNotEmpty()) append(" · ")
                            append(voucher.notes)
                        }
                    }
                    Text(
                        text = infoLine,
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onCopy) {
                    Icon(
                        imageVector = Icons.Rounded.ContentCopy,
                        contentDescription = "نسخ الكرت",
                        tint = colors.cyan,
                        modifier = Modifier.size(19.dp)
                    )
                }
                IconButton(onClick = onDelete) {
                    Icon(
                        imageVector = Icons.Rounded.DeleteOutline,
                        contentDescription = "حذف الكرت",
                        tint = colors.danger,
                        modifier = Modifier.size(19.dp)
                    )
                }
            }
        }
    }
}
