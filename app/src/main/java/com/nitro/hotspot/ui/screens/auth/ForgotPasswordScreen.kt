package com.nitro.hotspot.ui.screens.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AlternateEmail
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.LockReset
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.HeaderStatusBar
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.theme.LocalNitroColors

@Composable
fun ForgotPasswordScreen(
    state: AuthUiState,
    onEmailChange: (String) -> Unit,
    onSubmitReset: () -> Unit,
    onBackToLogin: () -> Unit,
    onToggleTheme: () -> Unit
) {
    val colors = LocalNitroColors.current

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
                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 18.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = colors.gold.copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                                    modifier = Modifier.size(42.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.LockReset,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(21.dp)
                                        )
                                    }
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = "استعادة كلمة المرور",
                                        color = colors.textPrimary,
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                    Text(
                                        text = "أدخل بريدك الإلكتروني لإرسال رابط إعادة التعيين",
                                        color = colors.textMuted,
                                        fontSize = 11.5.sp
                                    )
                                }
                            }

                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = colors.subCardFill,
                                border = BorderStroke(1.dp, colors.subCardBorder),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable(onClick = onBackToLogin)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.ArrowBack,
                                        contentDescription = "العودة لتسجيل الدخول",
                                        tint = colors.cyan,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = "رجوع",
                                        color = colors.cyan,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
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
                            Spacer(modifier = Modifier.height(10.dp))
                        }

                        NitroAuthTextField(
                            value = state.resetEmail,
                            onValueChange = onEmailChange,
                            label = "البريد الإلكتروني المسجّل",
                            leadingIcon = Icons.Rounded.AlternateEmail,
                            errorText = state.emailError,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Done,
                            onImeAction = onSubmitReset,
                            forceLtr = true
                        )

                        Spacer(modifier = Modifier.height(16.dp))

                        NitroAuthPrimaryButton(
                            text = "إرسال رابط الاستعادة",
                            icon = Icons.Rounded.Send,
                            isLoading = state.isSubmitting,
                            accent = colors.gold,
                            onClick = onSubmitReset
                        )
                    }
                }
            }
        }
    }
}
