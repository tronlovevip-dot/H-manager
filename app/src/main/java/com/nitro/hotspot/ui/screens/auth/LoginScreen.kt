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
import androidx.compose.material.icons.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Login
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.Security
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
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.HeaderStatusBar
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.theme.LocalNitroColors

@Composable
fun LoginScreen(
    state: AuthUiState,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSubmitLogin: () -> Unit,
    onNavigateToRegister: () -> Unit,
    onNavigateToForgotPassword: () -> Unit,
    onDismissDeletionNotice: () -> Unit,
    onToggleTheme: () -> Unit,
    onBackToPortal: (() -> Unit)? = null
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
                        .padding(horizontal = 14.dp, vertical = 18.dp),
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

                    NitroAuthFeedbackBanner(
                        message = state.adminDeletionNotice,
                        isError = true,
                        onDismiss = onDismissDeletionNotice
                    )

                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 18.dp) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = colors.cyan.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                modifier = Modifier.size(44.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.Security,
                                        contentDescription = null,
                                        tint = colors.cyan,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = "تسجيل دخول المشترك",
                                    color = colors.textPrimary,
                                    fontSize = 18.sp,
                                    fontWeight = FontWeight.Black
                                )
                                Text(
                                    text = "ادخل بحسابك الموثّق للوصول إلى لوحة كروت الشبكة",
                                    color = colors.textMuted,
                                    fontSize = 12.sp
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.divider)
                        Spacer(modifier = Modifier.height(14.dp))

                        NitroAuthFeedbackBanner(
                            message = state.generalError,
                            isError = true
                        )
                        if (!state.generalError.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(10.dp))
                        }

                        NitroAuthTextField(
                            value = state.loginEmail,
                            onValueChange = onEmailChange,
                            label = "البريد الإلكتروني",
                            leadingIcon = Icons.Rounded.AlternateEmail,
                            errorText = state.emailError,
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next,
                            forceLtr = true
                        )

                        Spacer(modifier = Modifier.height(12.dp))

                        NitroAuthTextField(
                            value = state.loginPassword,
                            onValueChange = onPasswordChange,
                            label = "كلمة المرور",
                            leadingIcon = Icons.Rounded.Lock,
                            errorText = state.passwordError,
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done,
                            onImeAction = onSubmitLogin,
                            isPassword = true
                        )

                        Spacer(modifier = Modifier.height(8.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            Text(
                                text = "نسيت كلمة المرور؟",
                                color = colors.gold,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                textDecoration = TextDecoration.Underline,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable(onClick = onNavigateToForgotPassword)
                                    .padding(horizontal = 6.dp, vertical = 4.dp)
                            )
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        NitroAuthPrimaryButton(
                            text = "دخول إلى البوابة",
                            icon = Icons.Rounded.Login,
                            isLoading = state.isSubmitting,
                            onClick = onSubmitLogin
                        )
                    }

                    CyberGlassCard(cornerRadius = 20.dp, contentPadding = 14.dp) {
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
                                    text = "مشترك جديد في شبكة NITRO؟",
                                    color = colors.textPrimary,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Text(
                                    text = "سجّل برقـم يمن موبايل (77) وبريدك الإلكتروني",
                                    color = colors.textMuted,
                                    fontSize = 11.5.sp
                                )
                            }

                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = colors.gold.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.50f)),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(14.dp))
                                    .clickable(onClick = onNavigateToRegister)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.PersonAdd,
                                        contentDescription = null,
                                        tint = colors.gold,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        text = "حساب جديد",
                                        color = colors.gold,
                                        fontSize = 12.sp,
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
}
