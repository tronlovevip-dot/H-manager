package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.viewmodel.AdminDashboardUiState

@Composable
internal fun AdminInboxTab(
    state: AdminDashboardUiState,
    onSelectThread: (com.nitro.hotspot.data.model.AdminChatThread) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        items(state.chatThreads, key = { it.uid }) { thread ->
            CyberGlassCard(
                cornerRadius = 16.dp,
                contentPadding = 12.dp,
                modifier = Modifier.clickable { onSelectThread(thread) }
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = thread.userName.ifBlank { thread.uid },
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black
                        )
                        Text(
                            text = thread.lastMessage,
                            color = colors.textMuted,
                            fontSize = 11.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    if (thread.unreadByAdmin > 0) {
                        Surface(
                            shape = CircleShape,
                            color = colors.gold.copy(alpha = 0.2f),
                            border = BorderStroke(1.dp, colors.gold)
                        ) {
                            Text(
                                text = "${thread.unreadByAdmin}",
                                color = colors.gold,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun AdminThreadDetailPane(
    state: AdminDashboardUiState,
    onReplyChange: (String) -> Unit,
    onSendReply: () -> Unit
) {
    val colors = LocalNitroColors.current
    val thread = state.selectedThread ?: return
    Column(
        modifier = Modifier
            .widthIn(max = 600.dp)
            .fillMaxSize()
            .navigationBarsPadding()
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
            Text(
                text = "محادثة: ${thread.userName.ifBlank { thread.uid }}",
                color = colors.textPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Black
            )
            if (thread.userPhone.isNotBlank()) {
                Text(
                    text = thread.userPhone,
                    color = colors.gold,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace
                )
            }
        }

        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(state.selectedThreadMessages, key = { it.id }) { msg ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (msg.isAdmin) colors.cyan.copy(alpha = 0.16f) else colors.subCardFill,
                    border = BorderStroke(
                        1.dp,
                        if (msg.isAdmin) colors.cyan.copy(alpha = 0.45f) else colors.subCardBorder
                    ),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text(
                            text = if (msg.isAdmin) "الإدارة MT" else thread.userName,
                            color = if (msg.isAdmin) colors.cyan else colors.gold,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = msg.text,
                            color = colors.textPrimary,
                            fontSize = 12.5.sp
                        )
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = state.replyInput,
                onValueChange = onReplyChange,
                placeholder = { Text("اكتب رد الإدارة MT...") },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = colors.cyan,
                    unfocusedBorderColor = colors.subCardBorder,
                    focusedTextColor = colors.textPrimary,
                    unfocusedTextColor = colors.textPrimary
                ),
                modifier = Modifier.weight(1f)
            )
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.cyan.copy(alpha = 0.22f),
                border = BorderStroke(1.dp, colors.cyan),
                modifier = Modifier
                    .size(50.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(enabled = !state.isSending, onClick = onSendReply)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.Send,
                        contentDescription = "إرسال",
                        tint = colors.cyan
                    )
                }
            }
        }
    }
}
