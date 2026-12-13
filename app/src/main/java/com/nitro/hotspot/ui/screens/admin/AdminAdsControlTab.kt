package com.nitro.hotspot.ui.screens.admin

import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Archive
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.DataUsage
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Unarchive
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.AdAnalyticsPeriod
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdRequirementMode
import com.nitro.hotspot.data.model.AdType
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AdSystemMath
import com.nitro.hotspot.viewmodel.AdminDashboardUiState
import java.text.SimpleDateFormat
import java.util.Date
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun AdminAdsControlTab(
    state: AdminDashboardUiState,
    onOpenAddAd: () -> Unit,
    onEditAd: (AdCampaign) -> Unit,
    onToggleEnabled: (AdCampaign, Boolean) -> Unit,
    onToggleArchive: (AdCampaign, Boolean) -> Unit,
    onRequestDelete: (AdCampaign) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val completedByAd = remember(state.adStats) {
        val map = mutableMapOf<String, Long>()
        for (stat in state.adStats) {
            map[stat.adId] = (map[stat.adId] ?: 0L) + stat.completedViews
        }
        map
    }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = colors.cyan.copy(alpha = 0.16f),
            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.55f)),
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 46.dp)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClick = onOpenAddAd)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Rounded.Add, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "إضافة إعلان جديد",
                    color = colors.cyan,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Black
                )
            }
        }

        if (state.ads.isEmpty()) {
            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 16.dp) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(Icons.Rounded.Campaign, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(30.dp))
                    Text(
                        text = "لا توجد إعلانات مضافة حتى الآن",
                        color = colors.textSecondary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "أضف إعلاناً نصياً أو صورة أو فيديو واختر ظهوره في بطائق نيترو أو كنافذة منبثقة.",
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(state.ads, key = { it.id }) { ad ->
                    val completedCount = completedByAd[ad.id] ?: 0L
                    val activeForClients = ad.isEnabled && !ad.isArchived
                    val statusLabel = when {
                        ad.isArchived -> "مؤرشف"
                        ad.isEnabled -> "مفعل للعرض"
                        else -> "معطل"
                    }
                    val statusTint = when {
                        ad.isArchived -> colors.gold
                        ad.isEnabled -> colors.emerald
                        else -> colors.danger
                    }
                    val placementsText = buildList {
                        if (ad.showInWheel) add("بطائق نيترو (${ad.wheelDurationSeconds}ث)")
                        if (ad.showInOverlay) add("نافذة منبثقة (${ad.overlayDurationSeconds}ث)")
                    }.joinToString(" • ").ifBlank { "بدون مكان عرض" }

                    CyberGlassCard(
                        cornerRadius = 16.dp,
                        borderColor = if (activeForClients) colors.emerald.copy(alpha = 0.45f) else colors.subCardBorder,
                        contentPadding = 12.dp
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Checkbox(
                                    checked = activeForClients,
                                    enabled = !ad.isArchived,
                                    onCheckedChange = { checked -> onToggleEnabled(ad, checked) },
                                    colors = CheckboxDefaults.colors(
                                        checkedColor = colors.emerald,
                                        uncheckedColor = colors.textMuted
                                    )
                                )
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = ad.title,
                                        color = colors.textPrimary,
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.Black,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${ad.adType.arabicLabel} • أولوية #${ad.priorityOrder} • الحجم: ${AdSystemMath.formatAdBytes(ad.fileSizeBytes)}",
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp
                                    )
                                }
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = statusTint.copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, statusTint.copy(alpha = 0.45f))
                                ) {
                                    Text(
                                        text = statusLabel,
                                        color = statusTint,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (ad.requirementMode == AdRequirementMode.MANDATORY) {
                                        colors.gold.copy(alpha = 0.14f)
                                    } else {
                                        colors.cyan.copy(alpha = 0.12f)
                                    }
                                ) {
                                    Text(
                                        text = if (ad.requirementMode == AdRequirementMode.MANDATORY) {
                                            "إلزامي (+${ad.rewardAttempts} محاولات)"
                                        } else {
                                            "اختياري (0 محاولة)"
                                        },
                                        color = if (ad.requirementMode == AdRequirementMode.MANDATORY) colors.gold else colors.cyan,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = colors.subCardFill
                                ) {
                                    Text(
                                        text = "مكتملة: $completedCount",
                                        color = colors.emerald,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                                if (ad.requirementMode == AdRequirementMode.MANDATORY && ad.rewardAttempts > 0) {
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = colors.gold.copy(alpha = 0.14f)
                                    ) {
                                        Text(
                                            text = "حد يومي: ${ad.maxDailyClaimsPerUser}",
                                            color = colors.gold,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                        )
                                    }
                                }
                            }

                            Text(
                                text = "أماكن العرض: $placementsText",
                                color = colors.textSecondary,
                                fontSize = 11.sp
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.4f)),
                                    modifier = Modifier
                                        .weight(1f)
                                        .defaultMinSize(minHeight = 36.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { onEditAd(ad) }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(6.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(Icons.Rounded.Edit, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(14.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("تعديل", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                }

                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.4f)),
                                    modifier = Modifier
                                        .weight(1f)
                                        .defaultMinSize(minHeight = 36.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { onToggleArchive(ad, !ad.isArchived) }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(6.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(
                                            imageVector = if (ad.isArchived) Icons.Rounded.Unarchive else Icons.Rounded.Archive,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(14.dp)
                                        )
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            text = if (ad.isArchived) "استعادة" else "أرشفة",
                                            color = colors.gold,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }

                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.danger.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.45f)),
                                    modifier = Modifier
                                        .weight(0.8f)
                                        .defaultMinSize(minHeight = 36.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { onRequestDelete(ad) }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(6.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(14.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("حذف", color = colors.danger, fontSize = 11.sp, fontWeight = FontWeight.Bold)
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
internal fun AdEditorDialog(
    existingAd: AdCampaign?,
    isBusy: Boolean,
    uploadProgress: Int?,
    onDismiss: () -> Unit,
    onSave: (
        title: String,
        adType: AdType,
        textContent: String,
        mode: AdRequirementMode,
        rewardAttempts: Int,
        maxDailyClaims: Int,
        showInWheel: Boolean,
        showInOverlay: Boolean,
        wheelSecs: Int,
        overlaySecs: Int,
        priority: Int,
        isEnabled: Boolean,
        mediaUri: Uri?
    ) -> Unit
) {
    val colors = LocalNitroColors.current
    val context = LocalContext.current

    var title by remember(existingAd?.id) { mutableStateOf(existingAd?.title.orEmpty()) }
    var adType by remember(existingAd?.id) { mutableStateOf(existingAd?.adType ?: AdType.TEXT) }
    var textContent by remember(existingAd?.id) { mutableStateOf(existingAd?.textContent.orEmpty()) }
    var requirementMode by remember(existingAd?.id) { mutableStateOf(existingAd?.requirementMode ?: AdRequirementMode.OPTIONAL) }
    var rewardAttemptsText by remember(existingAd?.id) {
        mutableStateOf((existingAd?.rewardAttempts?.takeIf { it > 0 } ?: 1).toString())
    }
    var maxDailyClaimsText by remember(existingAd?.id) {
        mutableStateOf((existingAd?.maxDailyClaimsPerUser?.takeIf { it > 0 } ?: 1).toString())
    }
    var showInWheel by remember(existingAd?.id) { mutableStateOf(existingAd?.showInWheel ?: true) }
    var showInOverlay by remember(existingAd?.id) { mutableStateOf(existingAd?.showInOverlay ?: true) }
    var wheelDurationText by remember(existingAd?.id) { mutableStateOf((existingAd?.wheelDurationSeconds ?: 10).toString()) }
    var overlayDurationText by remember(existingAd?.id) { mutableStateOf((existingAd?.overlayDurationSeconds ?: 15).toString()) }
    var priorityText by remember(existingAd?.id) { mutableStateOf((existingAd?.priorityOrder ?: 1).toString()) }
    var isEnabled by remember(existingAd?.id) { mutableStateOf(existingAd?.isEnabled ?: true) }
    var selectedMediaUri by remember(existingAd?.id) { mutableStateOf<Uri?>(null) }
    var selectedFileName by remember(existingAd?.id) { mutableStateOf("") }
    var selectedFileSize by remember(existingAd?.id) { mutableStateOf(existingAd?.fileSizeBytes ?: 0L) }
    var previewBitmap by remember(existingAd?.id) { mutableStateOf<ImageBitmap?>(null) }
    var showPreview by remember(existingAd?.id) { mutableStateOf(false) }

    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            selectedMediaUri = uri
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) selectedFileName = cursor.getString(nameIdx)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) selectedFileSize = cursor.getLong(sizeIdx)
                }
            }
        }
    }

    LaunchedEffect(selectedMediaUri, adType) {
        if (adType == AdType.IMAGE && selectedMediaUri != null) {
            previewBitmap = withContext(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openInputStream(selectedMediaUri!!)?.use { stream ->
                        BitmapFactory.decodeStream(stream)?.asImageBitmap()
                    }
                }.getOrNull()
            }
        } else if (adType != AdType.IMAGE) {
            previewBitmap = null
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (existingAd != null) "تعديل الإعلان" else "إضافة إعلان جديد",
                fontWeight = FontWeight.Black
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 460.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("اسم الإعلان") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Text("نوع الإعلان:", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AdType.entries.forEach { t ->
                        val active = adType == t
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (active) colors.cyan else colors.subCardBorder),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    adType = t
                                    selectedMediaUri = null
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 8.dp)) {
                                Text(
                                    text = t.arabicLabel,
                                    color = if (active) colors.cyan else colors.textSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                if (adType == AdType.TEXT) {
                    OutlinedTextField(
                        value = textContent,
                        onValueChange = { textContent = it },
                        label = { Text("محتوى الإعلان النصي") },
                        minLines = 3,
                        maxLines = 6,
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.cyan.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable {
                                mediaPicker.launch(if (adType == AdType.IMAGE) "image/*" else "video/*")
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = if (adType == AdType.IMAGE) Icons.Rounded.Image else Icons.Rounded.Movie,
                                contentDescription = null,
                                tint = colors.cyan,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = when {
                                    selectedFileName.isNotBlank() -> "$selectedFileName (${AdSystemMath.formatAdBytes(selectedFileSize)})"
                                    existingAd?.mediaUrl?.isNotBlank() == true -> "تغيير الملف الحالي (${AdSystemMath.formatAdBytes(existingAd.fileSizeBytes)})"
                                    adType == AdType.IMAGE -> "اختيار صورة من الجهاز (حتى 150 MB)"
                                    else -> "اختيار فيديو من الجهاز (حتى 150 MB)"
                                },
                                color = colors.cyan,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }

                Text("أماكن العرض:", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(checked = showInWheel, onCheckedChange = { showInWheel = it })
                    Text("بطائق نيترو", fontSize = 11.5.sp)
                    Spacer(Modifier.width(8.dp))
                    Checkbox(checked = showInOverlay, onCheckedChange = { showInOverlay = it })
                    Text("نافذة منبثقة", fontSize = 11.5.sp)
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = wheelDurationText,
                        onValueChange = { wheelDurationText = it.filter(Char::isDigit) },
                        label = { Text("مدة بطائق نيترو (ث)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = overlayDurationText,
                        onValueChange = { overlayDurationText = it.filter(Char::isDigit) },
                        label = { Text("مدة المنبثقة (ث)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                Text("وضع الإلزام والمكافأة:", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AdRequirementMode.entries.forEach { m ->
                        val active = requirementMode == m
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) colors.gold.copy(alpha = 0.2f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (active) colors.gold else colors.subCardBorder),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { requirementMode = m }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 8.dp)) {
                                Text(
                                    text = m.arabicLabel,
                                    color = if (active) colors.gold else colors.textSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                if (requirementMode == AdRequirementMode.MANDATORY) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = rewardAttemptsText,
                            onValueChange = { rewardAttemptsText = it.filter(Char::isDigit) },
                            label = { Text("محاولات المكافأة") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = maxDailyClaimsText,
                            onValueChange = { maxDailyClaimsText = it.filter(Char::isDigit) },
                            label = { Text("الحد اليومي / مستخدم") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Text(
                        text = "يختفي الإعلان عن المشترك تلقائياً بعد استهلاك الحد اليومي (${maxDailyClaimsText.ifBlank { "1" }} مرة/يوم) ويتجدد باليوم التالي.",
                        color = colors.gold,
                        fontSize = 10.sp
                    )
                }

                OutlinedTextField(
                    value = priorityText,
                    onValueChange = { priorityText = it.filter(Char::isDigit) },
                    label = { Text("الأولوية") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = isEnabled, onCheckedChange = { isEnabled = it })
                    Text("تفعيل العرض للمشتركين مباشرة", fontSize = 11.5.sp)
                }

                // Live Preview Toggle Before Saving
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = colors.subCardFill,
                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { showPreview = !showPreview }
                ) {
                    Row(
                        modifier = Modifier.padding(8.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.Visibility, contentDescription = null, tint = colors.gold, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (showPreview) "إخفاء معاينة الإعلان" else "معاينة الإعلان قبل الحفظ",
                            color = colors.gold,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                if (showPreview) {
                    CyberSubCard(cornerRadius = 12.dp, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = title.ifBlank { "عنوان الإعلان (معاينة)" },
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            if (adType == AdType.TEXT) {
                                Text(
                                    text = textContent.ifBlank { "سيظهر النص الإعلاني هنا..." },
                                    color = colors.textSecondary,
                                    fontSize = 11.5.sp
                                )
                            } else if (adType == AdType.IMAGE && previewBitmap != null) {
                                Image(
                                    bitmap = previewBitmap!!,
                                    contentDescription = "معاينة الصورة",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(110.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                )
                            } else {
                                Text(
                                    text = "ملف ${adType.arabicLabel}: ${selectedFileName.ifBlank { existingAd?.storagePath ?: "تم الاختيار" }}",
                                    color = colors.cyan,
                                    fontSize = 11.sp
                                )
                            }
                            Text(
                                text = "${requirementMode.arabicLabel} • بطائق نيترو=${wheelDurationText.ifBlank { "10" }}ث • المنبثقة=${overlayDurationText.ifBlank { "15" }}ث",
                                color = colors.gold,
                                fontSize = 10.sp
                            )
                        }
                    }
                }

                if (uploadProgress != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("جاري الرفع إلى السحابة: $uploadProgress%", fontSize = 11.sp, color = colors.cyan)
                        LinearProgressIndicator(
                            progress = { (uploadProgress / 100f).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !isBusy,
                onClick = {
                    onSave(
                        title,
                        adType,
                        textContent,
                        requirementMode,
                        rewardAttemptsText.toIntOrNull() ?: 1,
                        AdSystemMath.clampMaxDailyClaims(maxDailyClaimsText.toIntOrNull() ?: 1),
                        showInWheel,
                        showInOverlay,
                        wheelDurationText.toIntOrNull() ?: 10,
                        overlayDurationText.toIntOrNull() ?: 15,
                        priorityText.toIntOrNull() ?: 1,
                        isEnabled,
                        selectedMediaUri
                    )
                }
            ) {
                Text(if (isBusy) "جاري الحفظ..." else "حفظ الإعلان", fontWeight = FontWeight.Black)
            }
        },
        dismissButton = {
            TextButton(enabled = !isBusy, onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
internal fun AdminAdDataUsageSection(
    state: AdminDashboardUiState,
    dateFmt: SimpleDateFormat,
    onRefresh: () -> Unit,
    onSelectPeriod: (AdAnalyticsPeriod) -> Unit
) {
    val colors = LocalNitroColors.current
    val summary = state.adAnalyticsSummary

    CyberGlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.DataUsage, contentDescription = null, tint = colors.gold)
                    Column {
                        Text(
                            text = "استهلاك بيانات الإعلانات",
                            color = colors.textPrimary,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Black
                        )
                        if (summary.lastUpdatedMillis > 0L) {
                            Text(
                                text = "آخر تحديث: ${dateFmt.format(Date(summary.lastUpdatedMillis))}",
                                color = colors.textMuted,
                                fontSize = 10.sp
                            )
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = colors.cyan.copy(alpha = 0.14f),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(onClick = onRefresh)
                ) {
                    Icon(
                        Icons.Rounded.Refresh,
                        contentDescription = "تحديث استهلاك الإعلانات",
                        tint = colors.cyan,
                        modifier = Modifier.padding(6.dp).size(18.dp)
                    )
                }
            }

            // Timeframe Filter Chips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                AdAnalyticsPeriod.entries.forEach { period ->
                    val active = state.adAnalyticsPeriod == period
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (active) colors.gold.copy(alpha = 0.22f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (active) colors.gold else colors.subCardBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { onSelectPeriod(period) }
                    ) {
                        Text(
                            text = period.arabicLabel,
                            color = if (active) colors.gold else colors.textSecondary,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }

            // 7 KPI Cards Strip
            val metrics = listOf(
                Triple("تخزين السحابة", AdSystemMath.formatAdBytes(summary.storageUsedBytes), colors.cyan),
                Triple("مساحة الصور", AdSystemMath.formatAdBytes(summary.imageStorageBytes), colors.emerald),
                Triple("مساحة الفيديو", AdSystemMath.formatAdBytes(summary.videoStorageBytes), colors.gold),
                Triple("استهلاك التحميل الفعلي", AdSystemMath.formatAdBytes(summary.downloadedTransferBytes), colors.cyan),
                Triple("المشاهدات / المكتملة", "${summary.totalViews} / ${summary.totalCompletedViews}", colors.emerald),
                Triple("التخطي والإغلاق", "${summary.totalSkippedViews}", colors.danger),
                Triple("المحاولات الممنوحة", "${summary.totalAttemptsGranted} (نشط ${summary.activeAdsCount}/مؤرشف ${summary.archivedAdsCount})", colors.gold)
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                metrics.forEach { (label, valText, tint) ->
                    CyberSubCard(cornerRadius = 10.dp) {
                        Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
                            Text(label, color = colors.textMuted, fontSize = 9.5.sp)
                            Text(
                                text = valText,
                                color = tint,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }
            }

            Text(
                text = summary.transferTrackingNoteAr,
                color = colors.textMuted,
                fontSize = 10.sp
            )

            // Per-ad Breakdown List
            if (summary.perAdRows.isEmpty()) {
                Text(
                    text = "لا توجد إحصائيات مسجلة في هذه الفترة.",
                    color = colors.textMuted,
                    fontSize = 11.sp
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    summary.perAdRows.take(15).forEach { row ->
                        CyberSubCard(cornerRadius = 10.dp, modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(8.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = "${row.adTitle} (${row.adType.arabicLabel})",
                                        color = colors.textPrimary,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.weight(1f),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = if (row.isArchived) "مؤرشف" else if (row.isEnabled) "نشط" else "معطل",
                                        color = if (row.isArchived) colors.gold else if (row.isEnabled) colors.emerald else colors.danger,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                Text(
                                    text = "الحجم: ${AdSystemMath.formatAdBytes(row.fileSizeBytes)} • المشاهدات: ${row.viewsCount} • المكتملة: ${row.completedViews} • التخطي: ${row.skippedViews}",
                                    color = colors.textSecondary,
                                    fontSize = 10.sp
                                )
                                Text(
                                    text = "استهلاك التحميل: ${AdSystemMath.formatAdBytes(row.downloadedBytes)} (${row.actualDownloadCount} تنزيل غير مخبأ) • المحاولات: +${row.attemptsGranted}",
                                    color = colors.cyan,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
