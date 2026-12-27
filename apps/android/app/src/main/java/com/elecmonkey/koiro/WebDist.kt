package com.elecmonkey.koiro

import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream

/**
 * Serves the packaged web app at the address of the real site.
 *
 * Looks up files in the active OTA bundle directory first, then falls back to the APK's built-in
 * `assets/dist` (allowing unchanged hashed fonts to be reused with zero duplication).
 */
class WebDist(
    private val assets: AssetManager,
    private val updateManager: UpdateManager,
) {
    /** Returns null for requests that belong on the network (API calls, S3 media, external links). */
    fun respond(url: Uri): WebResourceResponse? {
        val path = url.path.orEmpty()
        if (!isSite(url) || path.startsWith("/api/")) return null

        val relative = path.removePrefix("/")
        if (relative.isEmpty()) return openAsset("index.html")

        // Try serving an exact packaged asset first so SPA routes containing dots (e.g. /staff/V.K克) still work.
        openAssetOrNull(relative)?.let { return it }

        // Missing files under static/ indicate a broken bundle; do not hide them behind index.html.
        if (relative.startsWith("static/")) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        return openAsset("index.html")
    }

    private fun openAsset(file: String): WebResourceResponse =
        openAssetOrNull(file)
            ?: WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun openAssetOrNull(file: String): WebResourceResponse? {
        val stream = openFromOtaOrApk(file) ?: return null
        // Content-hashed bundles under static/ are immutable; index.html stays no-cache for instant OTA switches.
        val cacheControl =
            if (file.startsWith("static/")) {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            }
        val headers = mapOf("Cache-Control" to cacheControl)
        return WebResourceResponse(mimeType(file), "utf-8", 200, "OK", headers, stream)
    }

    private fun openFromOtaOrApk(file: String): InputStream? {
        val otaDir = updateManager.activeBundleDir()
        if (otaDir != null) {
            val candidate = File(otaDir, file)
            if (candidate.isFile) {
                try {
                    return FileInputStream(candidate)
                } catch (_: IOException) {
                    // Fall through to APK assets.
                }
            }
        }
        return try {
            assets.open("dist/$file")
        } catch (_: IOException) {
            null
        }
    }

    private fun mimeType(file: String): String =
        when (file.substringAfterLast('.', "")) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "txt" -> "text/plain"
            else -> "application/octet-stream"
        }

    companion object {
        private const val HOST = "koiro.elecmonkey.com"
        const val HOME = "https://$HOST/"

        fun isSite(url: Uri): Boolean = url.scheme == "https" && url.host == HOST
    }
}
