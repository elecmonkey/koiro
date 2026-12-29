package com.elecmonkey.koiro

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

data class ImageCacheStats(
    val bytes: Long,
    val count: Int,
    val limitBytes: Long,
)

/**
 * Disk LRU cache for immutable public images (cover art and avatars under `/img/<uuid>.<ext>`).
 *
 * Served directly from `cacheDir/img-cache` so previously viewed covers render immediately even when
 * the app is cold-started offline.
 */
class ImageCache(
    cacheRoot: File,
) {
    private val dir = File(cacheRoot, "img-cache").apply { mkdirs() }
    private val trimmer = Executors.newSingleThreadExecutor()

    fun respond(request: WebResourceRequest): WebResourceResponse? {
        if (!request.method.equals("GET", ignoreCase = true)) return null
        val url = request.url
        val ext = immutableImageExtension(url) ?: return null
        val mime = mimeType(ext)
        val target = File(dir, "${sha256(url.toString())}.$ext")

        if (target.isFile && target.length() > 0L) {
            target.setLastModified(System.currentTimeMillis())
            return fileResponse(target, mime)
        }

        val fetched = fetchAndStore(url.toString(), target) ?: return null
        if (!trimmer.isShutdown) {
            trimmer.execute { trimIfNeeded() }
        }
        return fileResponse(fetched, mime)
    }

    /**
     * Returns the cached file for an immutable cover image URL, fetching it if absent.
     * Safe to call from a background thread (e.g. for loading MediaSession album artwork).
     */
    fun getOrFetchFile(urlString: String): File? {
        if (urlString.isEmpty()) return null
        val url = Uri.parse(urlString)
        val ext = immutableImageExtension(url) ?: return null
        val target = File(dir, "${sha256(urlString)}.$ext")
        if (target.isFile && target.length() > 0L) {
            target.setLastModified(System.currentTimeMillis())
            return target
        }
        val fetched = fetchAndStore(urlString, target) ?: return null
        if (!trimmer.isShutdown) {
            trimmer.execute { trimIfNeeded() }
        }
        return fetched
    }

    fun stats(): ImageCacheStats {
        val files = cachedFiles()
        return ImageCacheStats(
            bytes = files.sumOf { it.length() },
            count = files.size,
            limitBytes = MAX_CACHE_BYTES,
        )
    }

    fun clear() {
        dir.listFiles()?.forEach { it.delete() }
    }

    fun close() {
        trimmer.shutdown()
    }

    private fun cachedFiles(): Array<File> =
        dir.listFiles { file -> file.isFile && !file.name.endsWith(".tmp") } ?: emptyArray()

    private fun fetchAndStore(
        urlString: String,
        target: File,
    ): File? {
        var tmp: File? = null
        var connection: HttpURLConnection? = null
        return try {
            connection =
                (URL(urlString).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    instanceFollowRedirects = true
                }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null

            dir.mkdirs()
            tmp = File.createTempFile("img-", ".tmp", dir)
            connection.inputStream.use { input ->
                FileOutputStream(tmp).use { output ->
                    input.copyTo(output)
                }
            }
            if (tmp.length() == 0L) {
                tmp.delete()
                return null
            }
            if (!tmp.renameTo(target)) {
                tmp.delete()
                if (!target.isFile) return null
            }
            target
        } catch (_: IOException) {
            tmp?.delete()
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun fileResponse(
        file: File,
        mime: String,
    ): WebResourceResponse? =
        try {
            WebResourceResponse(mime, null, 200, "OK", RESPONSE_HEADERS, FileInputStream(file))
        } catch (_: IOException) {
            null
        }

    private fun trimIfNeeded() {
        val files = cachedFiles()
        var total = files.sumOf { it.length() }
        if (total <= MAX_CACHE_BYTES) return

        files.sortBy { it.lastModified() }
        for (file in files) {
            if (total <= TRIM_TARGET_BYTES) break
            val size = file.length()
            if (file.delete()) total -= size
        }
    }

    private fun immutableImageExtension(url: Uri): String? {
        if (url.scheme != "https" || !url.query.isNullOrEmpty()) return null
        val path = url.path.orEmpty()
        if (!path.contains("/img/")) return null
        val ext = path.substringAfterLast('.', "").lowercase()
        return ext.takeIf { it in IMAGE_EXTENSIONS }
    }

    private fun mimeType(ext: String): String =
        when (ext) {
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "avif" -> "image/avif"
            "svg" -> "image/svg+xml"
            else -> "application/octet-stream"
        }

    private fun sha256(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray())
        return buildString(digest.size * 2) {
            for (byte in digest) {
                append(HEX[(byte.toInt() ushr 4) and 0x0F])
                append(HEX[byte.toInt() and 0x0F])
            }
        }
    }

    private companion object {
        const val CONNECT_TIMEOUT_MS = 10_000
        const val READ_TIMEOUT_MS = 15_000
        const val MAX_CACHE_BYTES = 1024L * 1024L * 1024L
        const val TRIM_TARGET_BYTES = 850L * 1024L * 1024L
        const val HEX = "0123456789abcdef"
        val IMAGE_EXTENSIONS = setOf("png", "jpg", "jpeg", "webp", "gif", "avif", "svg")
        val RESPONSE_HEADERS =
            mapOf(
                "Cache-Control" to "public, max-age=31536000, immutable",
                "Access-Control-Allow-Origin" to "*",
            )
    }
}
