package com.nitro.hotspot.ui.screens.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.ChatMessage
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.screens.auth.NitroAuthFeedbackBanner
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.viewmodel.SupportChatViewModel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val quickSupportTopics = listOf(
    "لدي مشكلة في تفعيل الكرت",
    "السرعة ضعيفة حالياً",
    "أين أقرب نقطة بيع كروت؟",
    "استفسار عن كروت الهدايا WIN"
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SupportChatScreen(
    viewModel: SupportChatViewModel
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val listState = rememberLazyListState()

    val timeFormatter = remember {
        SimpleDateFormat("hh:mm a", Locale("ar"))
    }

    LaunchedEffect(state.messages.size) {
        if (state.messages.isNotEmpty()) {
            listState.animateScrollToItem(state.messages.lastIndex)
        }
    }

    NitroAmbientBackground {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
        ) {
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
                        text = "الدعم المباشر",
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
                            (if (state.isOnline) colors.emerald else colors.danger)
                                .copy(alpha = 0.50f)
                        ),
                        modifier = Modifier.align(Alignment.CenterEnd)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .background(
                                        if (state.isOnline) colors.emerald else colors.danger,
                                        CircleShape
                                    )
                            )
                            Text(
                                text = if (state.isOnline) "متصل" else "غير متصل",
                                color = if (state.isOnline) colors.emerald else colors.danger,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }

            // Messages area
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 600.dp)
                        .fillMaxSize()
                ) {
                    if (!state.errorMessage.isNullOrBlank()) {
                        Box(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                            NitroAuthFeedbackBanner(
                                message = state.errorMessage,
                                isError = true,
                                onDismiss = viewModel::dismissError
                            )
                        }
                    }

                    if (state.messages.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f)
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            CyberGlassCard(cornerRadius = 22.dp, contentPadding = 18.dp) {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Surface(
                                        shape = CircleShape,
                                        color = colors.cyan.copy(alpha = 0.16f),
                                        border = BorderStroke(1.2.dp, colors.cyan.copy(alpha = 0.50f)),
                                        modifier = Modifier.size(54.dp)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                imageVector = Icons.Rounded.Forum,
                                                contentDescription = null,
                                                tint = colors.cyan,
                                                modifier = Modifier.size(26.dp)
                                            )
                                        }
                                    }
                                    Text(
                                        text = "تواصل مباشرة مع إدارة ${state.siteName}",
                                        color = colors.textPrimary,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Black,
                                        textAlign = TextAlign.Center
                                    )
                                    Text(
                                        text = "اكتب استفسارك أو اختر أحد المواضيع السريعة أدناه ليصلك الرد مباشرة في هذه المحادثة.",
                                        color = colors.textSecondary,
                                        fontSize = 12.sp,
                                        textAlign = TextAlign.Center,
                                        lineHeight = 18.sp
                                    )

                                    Spacer(modifier = Modifier.height(4.dp))

                                    FlowRow(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        quickSupportTopics.forEach { topic ->
                                            Surface(
                                                shape = RoundedCornerShape(12.dp),
                                                color = colors.subCardFill,
                                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.35f)),
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(12.dp))
                                                    .clickable {
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                        viewModel.onMessageInputChange(topic)
                                                    }
                                            ) {
                                                Text(
                                                    text = topic,
                                                    color = colors.cyan,
                                                    fontSize = 11.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            state = listState,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            items(
                                items = state.messages,
                                key = { it.id }
                            ) { message ->
                                ChatMessageBubble(
                                    message = message,
                                    formattedTime = if (message.timestampMillis > 0L) {
                                        timeFormatter.format(Date(message.timestampMillis))
                                    } else {
                                        "الآن"
                                    }
                                )
                            }
                        }
                    }

                    // Bottom Message Composer Bar
                    Surface(
                        color = colors.glassDockFill,
                        border = BorderStroke(1.dp, colors.glassDockBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.Bottom
                        ) {
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = colors.pillFill,
                                border = BorderStroke(1.dp, colors.pillBorder),
                                modifier = Modifier.weight(1f)
                            ) {
                                OutlinedTextField(
                                    value = state.messageInput,
                                    onValueChange = viewModel::onMessageInputChange,
                                    maxLines = 4,
                                    placeholder = {
                                        Text("اكتب رسالتك للإدارة...", fontSize = 13.sp)
                                    },
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                                    keyboardActions = KeyboardActions(
                                        onSend = {
                                            if (state.messageInput.isNotBlank() && !state.isSending) {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                viewModel.sendMessage()
                                            }
                                        }
                                    ),
                                    textStyle = TextStyle(
                                        color = colors.textPrimary,
                                        fontSize = 13.5.sp
                                    ),
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedBorderColor = Color.Transparent,
                                        unfocusedBorderColor = Color.Transparent,
                                        cursorColor = colors.cyan
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            val canSend = state.messageInput.isNotBlank() && !state.isSending
                            Surface(
                                shape = RoundedCornerShape(15.dp),
                                color = if (canSend) {
                                    colors.cyan.copy(alpha = 0.22f)
                                } else {
                                    colors.subCardFill
                                },
                                border = BorderStroke(
                                    1.2.dp,
                                    if (canSend) colors.cyan.copy(alpha = 0.65f) else colors.subCardBorder
                                ),
                                modifier = Modifier
                                    .defaultMinSize(minWidth = 50.dp, minHeight = 52.dp)
                                    .clip(RoundedCornerShape(15.dp))
                                    .clickable(enabled = canSend) {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        viewModel.sendMessage()
                                    }
                            ) {
                                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(12.dp)) {
                                    if (state.isSending) {
                                        CircularProgressIndicator(
                                            color = colors.cyan,
                                            strokeWidth = 2.dp,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    } else {
                                        Icon(
                                            imageVector = Icons.AutoMirrored.Rounded.Send,
                                            contentDescription = "إرسال",
                                            tint = if (canSend) colors.cyan else colors.textMuted,
                                            modifier = Modifier.size(21.dp)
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

@Composable
private fun ChatMessageBubble(
    message: ChatMessage,
    formattedTime: String
) {
    val colors = LocalNitroColors.current
    val isAdmin = message.isAdmin

    // In RTL LayoutDirection:
    // Arrangement.Start aligns to the RIGHT (Customer messages).
    // Arrangement.End aligns to the LEFT (Admin replies).
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (isAdmin) Arrangement.End else Arrangement.Start
    ) {
        val bubbleShape = if (isAdmin) {
            RoundedCornerShape(topStart = 18.dp, topEnd = 4.dp, bottomStart = 18.dp, bottomEnd = 18.dp)
        } else {
            RoundedCornerShape(topStart = 4.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp)
        }

        val fillColor = if (isAdmin) {
            if (colors.isDark) Color(0xFF1A1409) else Color(0xFFFFF8EB)
        } else {
            if (colors.isDark) Color(0xFF0E233A) else Color(0xFFE6F4FE)
        }

        val borderColor = if (isAdmin) {
            colors.gold.copy(alpha = 0.55f)
        } else {
            colors.cyan.copy(alpha = 0.50f)
        }

        Surface(
            shape = bubbleShape,
            color = fillColor,
            border = BorderStroke(1.dp, borderColor),
            modifier = Modifier.widthIn(min = 120.dp, max = 300.dp)
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                if (isAdmin) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = colors.gold.copy(alpha = 0.20f),
                        border = BorderStroke(0.8.dp, colors.gold.copy(alpha = 0.55f))
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.SupportAgent,
                                contentDescription = null,
                                tint = colors.gold,
                                modifier = Modifier.size(12.dp)
                            )
                            Text(
                                text = "الإدارة",
                                color = colors.gold,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }
                }

                Text(
                    text = message.text,
                    color = colors.textPrimary,
                    fontSize = 13.5.sp,
                    lineHeight = 19.sp
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = formattedTime,
                        color = colors.textMuted,
                        fontSize = 10.sp
                    )
                    if (!isAdmin) {
                        Spacer(modifier = Modifier.width(4.dp))
                        Icon(
                            imageVector = Icons.Rounded.Check,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(12.dp)
                        )
                    }
                }
            }
        }
    }
}
