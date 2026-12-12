package com.nitro.hotspot.data.media

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

data class CachedAdMediaResult(
    val localFile: File,
    val cacheHit: Boolean,
    val bytesTransferred: Long
)

class AdMediaCacheManager(context: Context) {
    private val cacheRoot = File(context.applicationContext.cacheDir, "nitro_ads").apply {
        if (!exists()) mkdirs()
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .build()

    suspend fun getOrDownloadMedia(
        mediaUrl: String,
        mimeType: String,
        declaredSizeBytes: Long
    ): Result<CachedAdMediaResult> = withContext(Dispatchers.IO) {
        if (mediaUrl.isBlank()) {
            return@withContext Result.failure(IllegalArgumentException("Empty media URL"))
        }

        val ext = when {
            mimeType.contains("png", ignoreCase = true) -> ".png"
            mimeType.contains("webp", ignoreCase = true) -> ".webp"
            mimeType.contains("mp4", ignoreCase = true) -> ".mp4"
            mimeType.contains("webm", ignoreCase = true) -> ".webm"
            mimeType.contains("video", ignoreCase = true) -> ".mp4"
            else -> ".jpg"
        }
        val key = sha256Hex(mediaUrl)
        val targetFile = File(cacheRoot, "$key$ext")

        if (targetFile.exists() && targetFile.length() > 0L) {
            return@withContext Result.success(
                CachedAdMediaResult(
                    localFile = targetFile,
                    cacheHit = true,
                    bytesTransferred = 0L
                )
            )
        }

        if (mediaUrl.startsWith("data:image/", ignoreCase = true)) {
            return@withContext runCatching {
                val base64Part = mediaUrl.substringAfter("base64,", "")
                require(base64Part.isNotEmpty()) { "Invalid inline image payload" }
                val decoded = android.util.Base64.decode(base64Part, android.util.Base64.DEFAULT)
                FileOutputStream(targetFile).use { output ->
                    output.write(decoded)
                    output.flush()
                }
                CachedAdMediaResult(
                    localFile = targetFile,
                    cacheHit = true,
                    bytesTransferred = 0L
                )
            }
        }

        val tempFile = File(cacheRoot, "$key.tmp")
        runCatching {
            val request = Request.Builder().url(mediaUrl).get().build()
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    throw IllegalStateException("HTTP ${response.code}")
                }
                val body = response.body ?: throw IllegalStateException("Empty body")
                var downloaded = 0L
                body.byteStream().use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read
                        }
                        output.flush()
                    }
                }
                if (targetFile.exists()) targetFile.delete()
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }
                CachedAdMediaResult(
                    localFile = targetFile,
                    cacheHit = false,
                    bytesTransferred = if (downloaded > 0L) downloaded else declaredSizeBytes.coerceAtLeast(0L)
                )
            }
        }.onFailure {
            if (tempFile.exists()) tempFile.delete()
        }
    }

    private fun sha256Hex(value: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(value.toByteArray())
        return bytes.joinToString("") { "%02x".format(it) }.take(32)
    }
}
