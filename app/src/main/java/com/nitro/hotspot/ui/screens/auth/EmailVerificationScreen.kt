package com.nitro.hotspot.ui.screens.auth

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowForward
import androidx.compose.material.icons.rounded.ForwardToInbox
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.MarkEmailRead
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.HeaderStatusBar
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.theme.LocalNitroColors

@Composable
fun EmailVerificationScreen(
    state: AuthUiState,
    onCheckVerification: () -> Unit,
    onResendEmail: () -> Unit,
    onSignOut: () -> Unit,
    onToggleTheme: () -> Unit,
    onBackToPortal: (() -> Unit)? = null
) {
    val colors = LocalNitroColors.current
    val targetEmail = state.verifiedAccountEmail
        .ifBlank { state.currentUserProfile?.email.orEmpty() }
        .ifBlank { state.registerEmail }

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            HeaderStatusBar(
                siteName = state.siteName,
                networkBannerTitle = state.networkBannerTitle,
                isOnline = state.isOnline,
                themeMode = state.themeMode,
                onToggleTheme = onToggleTheme,
                onOpenApps = null
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 520.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    if (onBackToPortal != null) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.subCardFill,
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.35f)),
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .clickable(onClick = onBackToPortal)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.ArrowForward,
                                    contentDescription = "العودة لصفحة إدخال الكرت",
                                    tint = colors.cyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "العودة إلى صفحة إدخال الكرت",
                                    color = colors.cyan,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                            }
                        }
                    }

                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 18.dp) {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = colors.cyan.copy(alpha = 0.14f),
                                border = BorderStroke(1.4.dp, colors.cyan.copy(alpha = 0.55f)),
                                modifier = Modifier.size(66.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.MarkEmailRead,
                                        contentDescription = null,
                                        tint = colors.cyan,
                                        modifier = Modifier.size(32.dp)
                                    )
                                }
                            }

                            Text(
                                text = "تفعيل البريد الإلكتروني مطلوب",
                                color = colors.textPrimary,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Black,
                                textAlign = TextAlign.Center
                            )

                            Text(
                                text = "تم إرسال رابط التفعيل إلى بريدك الإلكتروني. افتح الرسالة واضغط على رابط التأكيد قبل متابعة استخدام البوابة:",
                                color = colors.textSecondary,
                                fontSize = 12.5.sp,
                                lineHeight = 19.sp,
                                textAlign = TextAlign.Center
                            )

                            if (targetEmail.isNotBlank()) {
                                CyberGlassCard(
                                    cornerRadius = 14.dp,
                                    borderColor = colors.gold.copy(alpha = 0.45f),
                                    contentPadding = 10.dp
                                ) {
                                    Text(
                                        text = targetEmail,
                                        color = colors.gold,
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontFamily = FontFamily.Monospace,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.divider)
                        Spacer(modifier = Modifier.height(14.dp))

                        NitroAuthFeedbackBanner(
                            message = state.generalError,
                            isError = true
                        )
                        NitroAuthFeedbackBanner(
                            message = state.infoMessage,
                            isError = false
                        )
                        if (!state.generalError.isNullOrBlank() || !state.infoMessage.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(12.dp))
                        }

                        NitroAuthPrimaryButton(
                            text = "تحقق من التفعيل (Check Verification)",
                            icon = Icons.Rounded.VerifiedUser,
                            isLoading = state.isSubmitting,
                            accent = colors.emerald,
                            onClick = onCheckVerification
                        )

                        Spacer(modifier = Modifier.height(10.dp))

                        val resendEnabled = !state.isSubmitting && state.resendCooldownSeconds == 0
                        val resendLabel = if (state.resendCooldownSeconds > 0) {
                            "إعادة إرسال الرابط (${state.resendCooldownSeconds}ث)"
                        } else {
                            "إعادة إرسال الرابط"
                        }

                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = colors.subCardFill,
                            border = BorderStroke(
                                1.2.dp,
                                if (resendEnabled) colors.cyan.copy(alpha = 0.45f) else colors.subCardBorder
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 48.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .clickable(enabled = resendEnabled, onClick = onResendEmail)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 13.dp, horizontal = 14.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.ForwardToInbox,
                                    contentDescription = null,
                                    tint = if (resendEnabled) colors.cyan else colors.textMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = resendLabel,
                                    color = if (resendEnabled) colors.cyan else colors.textMuted,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.danger.copy(alpha = 0.10f),
                            border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.35f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 46.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .clickable(onClick = onSignOut)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 11.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Logout,
                                    contentDescription = null,
                                    tint = colors.danger,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "تسجيل الخروج أو استخدام بريد آخر",
                                    color = colors.danger,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
