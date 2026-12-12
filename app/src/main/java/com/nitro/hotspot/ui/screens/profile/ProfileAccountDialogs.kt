package com.nitro.hotspot.ui.screens.profile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.theme.LocalNitroColors
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

@Composable
internal fun EditProfileDialog(
    initialName: String,
    initialPhone: String,
    isAdminNameLocked: Boolean,
    isSubmitting: Boolean,
    onDismiss: () -> Unit,
    onSave: (String, String) -> Unit
) {
    val colors = LocalNitroColors.current
    var name by remember { mutableStateOf(if (isAdminNameLocked) "MT" else initialName) }
    var phone by remember { mutableStateOf(initialPhone) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تعديل بيانات الحساب", fontWeight = FontWeight.Black) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { if (!isAdminNameLocked) name = it },
                    enabled = !isAdminNameLocked,
                    label = { Text(if (isAdminNameLocked) "اسم المدير ثابت (MT)" else "اسم المستخدم / الاسم الكامل") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = colors.cyan)
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text("رقم هاتف يمن موبايل (77xxxxxxx)") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = colors.gold)
                )
            }
        },
        confirmButton = {
            TextButton(enabled = !isSubmitting, onClick = { onSave(name, phone) }) {
                Text(if (isSubmitting) "جاري الحفظ..." else "حفظ التعديلات", color = colors.cyan, fontWeight = FontWeight.Black)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("إلغاء", color = colors.textMuted)
            }
        }
    )
}

@Composable
internal fun ChangePasswordDialog(
    isSubmitting: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (String, String) -> Unit
) {
    val colors = LocalNitroColors.current
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تغيير كلمة السر", fontWeight = FontWeight.Black) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = currentPw,
                    onValueChange = { currentPw = it },
                    label = { Text("كلمة السر الحالية") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = colors.gold)
                )
                OutlinedTextField(
                    value = newPw,
                    onValueChange = { newPw = it },
                    label = { Text("كلمة السر الجديدة (6+ أحرف)") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = colors.cyan)
                )
            }
        },
        confirmButton = {
            TextButton(enabled = !isSubmitting, onClick = { onSubmit(currentPw, newPw) }) {
                Text(if (isSubmitting) "جاري التحديث..." else "تحديث كلمة السر", color = colors.cyan, fontWeight = FontWeight.Black)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("إلغاء", color = colors.textMuted)
            }
        }
    )
}

@Composable
internal fun AvatarStudioDialog(
    currentAvatarData: String,
    isSubmitting: Boolean,
    onPickGalleryPhoto: () -> Unit,
    onSelectPreset: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalNitroColors.current
    Dialog(onDismissRequest = onDismiss) {
        GlassDockContainer(cornerRadius = 24.dp, contentPadding = 16.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("استوديو صورة الحساب", color = colors.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Black)
                Text("اختر أيقونة نيون سايبر أو ارفع صورة مضغوطة من المعرض:", color = colors.textMuted, fontSize = 11.5.sp)

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    avatarPresets.chunked(3).forEach { rowPresets ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            rowPresets.forEach { preset ->
                                val selected = currentAvatarData == preset.id
                                val accent = Color(preset.accentHex)
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = if (selected) accent.copy(alpha = 0.24f) else colors.subCardFill,
                                    border = BorderStroke(1.2.dp, if (selected) accent else accent.copy(alpha = 0.35f)),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(14.dp))
                                        .clickable(enabled = !isSubmitting) { onSelectPreset(preset.id) }
                                ) {
                                    Column(
                                        modifier = Modifier.padding(vertical = 10.dp, horizontal = 4.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(preset.icon, contentDescription = null, tint = accent, modifier = Modifier.size(22.dp))
                                        Text(preset.label, color = colors.textPrimary, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                                    }
                                }
                            }
                        }
                    }
                }

                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = colors.gold.copy(alpha = 0.16f),
                    border = BorderStroke(1.2.dp, colors.gold.copy(alpha = 0.55f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .clickable(enabled = !isSubmitting, onClick = onPickGalleryPhoto)
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, tint = colors.gold, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("رفع صورة مضغوطة من المعرض", color = colors.gold, fontSize = 12.sp, fontWeight = FontWeight.Black)
                    }
                }

                TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) {
                    Text("إغلاق", color = colors.textMuted)
                }
            }
        }
    }
}

internal fun compressUriToBase64Avatar(context: android.content.Context, uri: Uri): String? {
    return runCatching {
        context.contentResolver.openInputStream(uri)?.use { stream ->
            val original = BitmapFactory.decodeStream(stream) ?: return@use null
            val maxDim = 160f
            val scale = minOf(maxDim / original.width, maxDim / original.height, 1f)
            val targetW = (original.width * scale).roundToInt().coerceAtLeast(32)
            val targetH = (original.height * scale).roundToInt().coerceAtLeast(32)
            val scaled = if (scale < 1f) Bitmap.createScaledBitmap(original, targetW, targetH, true) else original
            var quality = 78
            var bytes: ByteArray
            do {
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
                bytes = out.toByteArray()
                quality -= 12
            } while (bytes.size > 110_000 && quality >= 25)
            "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        }
    }.getOrNull()
}
