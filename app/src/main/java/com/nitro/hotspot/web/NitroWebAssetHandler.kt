package com.nitro.hotspot.web

import android.content.Context
import android.webkit.MimeTypeMap
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import com.nitro.hotspot.ota.NitroOtaManager
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.util.Locale

/**
 * Serves the single-source-of-truth Web frontend bundle (`app/src/main/assets/`)
 * over a secure HTTPS origin (`https://appassets.androidplatform.net/`).
 *
 * Using an HTTPS virtual origin ensures ES modules, `crypto.subtle`, IndexedDB,
 * Firebase Auth/Firestore, and `getUserMedia` (QR camera scanner) behave identically
 * to the Web app without any `file://` origin restrictions.
 */
object NitroWebAssetHandler {

    const val ASSET_HOST = "appassets.androidplatform.net"
    const val BASE_URL = "https://$ASSET_HOST/"
    const val ENTRY_URL = "https://$ASSET_HOST/index.html"

    fun createAssetLoader(context: Context): WebViewAssetLoader {
        val appContext = context.applicationContext
        return WebViewAssetLoader.Builder()
            .setDomain(ASSET_HOST)
            .setHttpAllowed(false)
            .addPathHandler("/", WebBundlePathHandler(appContext))
            .build()
    }

    private class WebBundlePathHandler(
        private val context: Context
    ) : WebViewAssetLoader.PathHandler {

        override fun handle(path: String): WebResourceResponse? {
            val normalized = sanitizeAssetPath(path) ?: return null

            // Never intercept virtual /api/* requests as static assets.
            if (normalized == "api" || normalized.startsWith("api/")) {
                return null
            }

            val candidate = if (normalized.isEmpty()) "index.html" else normalized
            openWebAsset(candidate)?.let { return it }

            // SPA fallback: client-side routes without a file extension resolve to index.html.
            val lastSegment = candidate.substringAfterLast('/')
            if (!lastSegment.contains('.')) {
                return openWebAsset("index.html")
            }

            return null
        }

        private fun openWebAsset(relativePath: String): WebResourceResponse? {
            val inputStream = openFromOtaOrBundledAssets(relativePath) ?: return null
            val mimeType = resolveMimeType(relativePath)
            val encoding = if (isTextMime(mimeType)) "UTF-8" else null
            val headers = hashMapOf(
                "Access-Control-Allow-Origin" to "https://$ASSET_HOST",
                "Cache-Control" to if (relativePath.startsWith("assets/")) {
                    "public, max-age=31536000, immutable"
                } else {
                    "no-cache"
                }
            )
            return WebResourceResponse(
                mimeType,
                encoding,
                200,
                "OK",
                headers,
                inputStream
            )
        }

        private fun openFromOtaOrBundledAssets(relativePath: String): InputStream? {
            val otaDir = NitroOtaManager.resolveActiveWebDir(context)
            if (otaDir != null) {
                val otaStream = runCatching {
                    val baseCanonical = otaDir.canonicalPath.let {
                        if (it.endsWith(File.separator)) it else it + File.separator
                    }
                    val targetFile = File(otaDir, relativePath)
                    if (targetFile.isFile && targetFile.canonicalPath.startsWith(baseCanonical)) {
                        FileInputStream(targetFile)
                    } else {
                        null
                    }
                }.getOrNull()
                if (otaStream != null) {
                    return otaStream
                }
            }

            return try {
                context.assets.open(relativePath)
            } catch (_: IOException) {
                null
            }
        }
    }

    internal fun sanitizeAssetPath(rawPath: String): String? {
        if (rawPath.contains('\u0000') || rawPath.contains('\\')) return null
        val trimmed = rawPath.trimStart('/')
        if (trimmed.isEmpty()) return ""
        val segments = trimmed.split('/')
        for (segment in segments) {
            if (segment == ".." || segment == ".") return null
        }
        return trimmed
    }

    internal fun resolveMimeType(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase(Locale.ROOT)
        return when (ext) {
            "html", "htm" -> "text/html"
            "js", "mjs", "cjs" -> "application/javascript"
            "css" -> "text/css"
            "json", "webmanifest" -> "application/json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "mp4" -> "video/mp4"
            "webm" -> "video/webm"
            "mp3" -> "audio/mpeg"
            "wav" -> "audio/wav"
            "dat", "bin" -> "application/octet-stream"
            else -> runCatching {
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
            }.getOrNull() ?: "application/octet-stream"
        }
    }

    private fun isTextMime(mimeType: String): Boolean {
        return mimeType.startsWith("text/") ||
            mimeType == "application/javascript" ||
            mimeType == "application/json" ||
            mimeType == "image/svg+xml"
    }
}
