package com.elecmonkey.koiro

import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

data class AudioCacheItem(
    val versionId: String,
    val songId: String,
    val title: String,
    val artist: String,
    val versionName: String,
    val bytes: Long,
    val lastUsedAt: Long,
)

data class AudioCacheStats(
    val bytes: Long,
    val limitBytes: Long,
    val items: List<AudioCacheItem>,
)

/**
 * Disk LRU cache (20 GB cap) for audio playback requests (`GET /api/audio/{versionId}`).
 *
 * - Cache hit: serves immediately from disk with full HTTP `206 Partial Content` Range support so
 *   seeking works offline and with zero latency. Also triggers a lightweight background redirect
 *   check to detect replaced audio sources on the same `versionId`.
 * - Cache miss: lets WebView stream immediately for instant playback while downloading the complete
 *   file in the background so subsequent replays and offline playback hit disk.
 */
class AudioCache(
    cacheRoot: File,
) {
    private val dir = File(cacheRoot, "audio-cache").apply { mkdirs() }
    private val worker = Executors.newSingleThreadExecutor()
    private val inFlight = ConcurrentHashMap.newKeySet<String>()
    private val activeDiskServed = ConcurrentHashMap.newKeySet<String>()
    private val lastCheckedAt = ConcurrentHashMap<String, Long>()
    private val trackMetaMemory = ConcurrentHashMap<String, TrackMeta>()

    private data class TrackMeta(
        val songId: String = "",
        val title: String = "",
        val artist: String = "",
        val versionName: String = "",
        val mime: String = "audio/mpeg",
        val objectKey: String = "",
    )

    fun respond(request: WebResourceRequest): WebResourceResponse? {
        if (!request.method.equals("GET", ignoreCase = true)) return null
        val url = request.url
        val versionId = parseAudioVersionId(url) ?: return null

        val dataFile = dataFile(versionId)
        val cookie = CookieManager.getInstance().getCookie(url.toString())
        val rangeHeader = request.requestHeaders["Range"] ?: request.requestHeaders["range"]
        val isInitialRequest = isInitialRangeRequest(rangeHeader)

        if (dataFile.isFile && dataFile.length() > 0L) {
            // Do not hijack mid-file seek requests for a playback that originally started streaming from S3,
            // otherwise Chromium aborts when the response ETag/source switches mid-stream.
            if (isInitialRequest || versionId in activeDiskServed) {
                activeDiskServed.add(versionId)
                dataFile.setLastModified(System.currentTimeMillis())
                val meta = readMeta(versionId)
                scheduleValidationIfDue(versionId, url.toString(), cookie, meta.objectKey)
                return serveFile(versionId, dataFile, meta.mime, rangeHeader)
            }
            return null
        }

        if (isInitialRequest) {
            activeDiskServed.remove(versionId)
        }
        // First play: stream via WebView immediately while caching the full track in the background.
        scheduleDownload(versionId, url.toString(), cookie)
        return null
    }

    /** Records track display metadata so the cache manager can show human-readable song names offline. */
    fun recordTrackMeta(
        versionId: String,
        songId: String,
        title: String,
        artist: String,
        versionName: String,
    ) {
        if (!isSafeId(versionId)) return
        val current = trackMetaMemory[versionId] ?: readMeta(versionId)
        val updated =
            current.copy(
                songId = songId.ifEmpty { current.songId },
                title = title.ifEmpty { current.title },
                artist = artist.ifEmpty { current.artist },
                versionName = versionName.ifEmpty { current.versionName },
            )
        trackMetaMemory[versionId] = updated
        if (dataFile(versionId).isFile) {
            writeMeta(versionId, updated)
        }
    }

    fun stats(): AudioCacheStats {
        val files = cachedDataFiles()
        val items =
            files
                .map { file ->
                    val id = file.name.removeSuffix(DATA_SUFFIX)
                    val meta = readMeta(id)
                    AudioCacheItem(
                        versionId = id,
                        songId = meta.songId,
                        title = meta.title,
                        artist = meta.artist,
                        versionName = meta.versionName,
                        bytes = file.length(),
                        lastUsedAt = file.lastModified(),
                    )
                }.sortedByDescending { it.lastUsedAt }
        return AudioCacheStats(
            bytes = items.sumOf { it.bytes },
            limitBytes = MAX_CACHE_BYTES,
            items = items,
        )
    }

    fun deleteItem(versionId: String): Boolean {
        if (!isSafeId(versionId)) return false
        activeDiskServed.remove(versionId)
        lastCheckedAt.remove(versionId)
        val removed = dataFile(versionId).delete()
        metaFile(versionId).delete()
        return removed
    }

    fun clear() {
        activeDiskServed.clear()
        lastCheckedAt.clear()
        dir.listFiles()?.forEach { it.delete() }
    }

    fun close() {
        worker.shutdown()
    }

    private fun scheduleDownload(
        versionId: String,
        apiUrl: String,
        cookie: String?,
    ) {
        if (worker.isShutdown || !inFlight.add(versionId)) return
        worker.execute {
            try {
                downloadAndStore(versionId, apiUrl, cookie, expectedObjectKey = null)
            } finally {
                inFlight.remove(versionId)
            }
        }
    }

    /**
     * Checks at most once every 5 minutes whether the backend still redirects this `versionId` to the
     * same S3 object key. If the user replaced the audio source, re-downloads it silently.
     */
    private fun scheduleValidationIfDue(
        versionId: String,
        apiUrl: String,
        cookie: String?,
        cachedObjectKey: String,
    ) {
        if (worker.isShutdown || cachedObjectKey.isEmpty()) return
        val now = System.currentTimeMillis()
        val prev = lastCheckedAt[versionId] ?: 0L
        if (now - prev < VALIDATE_INTERVAL_MS) return
        if (!inFlight.add(versionId)) return
        lastCheckedAt[versionId] = now

        worker.execute {
            try {
                val resolved = resolveRedirect(apiUrl, cookie) ?: return@execute
                val remoteKey = extractObjectKey(resolved)
                if (remoteKey.isNotEmpty() && remoteKey != cachedObjectKey) {
                    downloadFromSignedUrl(versionId, resolved, remoteKey)
                }
            } finally {
                inFlight.remove(versionId)
            }
        }
    }

    private fun downloadAndStore(
        versionId: String,
        apiUrl: String,
        cookie: String?,
        expectedObjectKey: String?,
    ) {
        val signedUrl = resolveRedirect(apiUrl, cookie) ?: return
        val objectKey = extractObjectKey(signedUrl)
        if (expectedObjectKey != null && objectKey == expectedObjectKey) return
        downloadFromSignedUrl(versionId, signedUrl, objectKey)
    }

    private fun resolveRedirect(
        apiUrl: String,
        cookie: String?,
    ): String? {
        var connection: HttpURLConnection? = null
        return try {
            connection =
                (URL(apiUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = false
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    if (!cookie.isNullOrEmpty()) {
                        setRequestProperty("Cookie", cookie)
                    }
                }
            val code = connection.responseCode
            if (code in 300..399) {
                connection.getHeaderField("Location")
            } else {
                null
            }
        } catch (_: IOException) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun downloadFromSignedUrl(
        versionId: String,
        signedUrl: String,
        objectKey: String,
    ) {
        var tmp: File? = null
        var connection: HttpURLConnection? = null
        try {
            connection =
                (URL(signedUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = true
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = STREAM_READ_TIMEOUT_MS
                }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return

            val rawContentType = connection.contentType?.substringBefore(';')?.trim()?.lowercase().orEmpty()
            if (
                rawContentType.startsWith("text/") ||
                rawContentType == "application/json" ||
                rawContentType == "application/xml"
            ) {
                return
            }
            val contentType =
                rawContentType
                    .takeIf { it.isNotEmpty() && it != "application/octet-stream" }
                    ?: guessAudioMime(objectKey)

            val expectedLength = connection.contentLengthLong

            dir.mkdirs()
            tmp = File.createTempFile("audio-", ".tmp", dir)
            var downloaded = 0L
            connection.inputStream.use { input ->
                FileOutputStream(tmp).use { output ->
                    val buffer = ByteArray(32 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        downloaded += read
                    }
                }
            }
            if (downloaded <= 0L || (expectedLength > 0L && downloaded != expectedLength)) {
                tmp.delete()
                return
            }

            // Write metadata before exposing the `.bin` file so concurrent readers see the right MIME type.
            val existing = trackMetaMemory[versionId] ?: readMeta(versionId)
            val updated = existing.copy(mime = contentType, objectKey = objectKey)
            trackMetaMemory[versionId] = updated
            writeMeta(versionId, updated)

            val target = dataFile(versionId)
            if (!tmp.renameTo(target)) {
                target.delete()
                if (!tmp.renameTo(target)) {
                    tmp.delete()
                    return
                }
            }

            lastCheckedAt[versionId] = System.currentTimeMillis()
            trimIfNeeded()
        } catch (_: IOException) {
            tmp?.delete()
        } finally {
            connection?.disconnect()
        }
    }

    private fun serveFile(
        versionId: String,
        file: File,
        mime: String,
        rangeHeader: String?,
    ): WebResourceResponse? {
        val totalLength = file.length()
        if (totalLength <= 0L) return null

        // Local disk is already the cache; disable Chromium's HTTP cache to prevent 206 range splicing bugs.
        val baseHeaders =
            mutableMapOf(
                "Accept-Ranges" to "bytes",
                "Cache-Control" to "no-store",
                "ETag" to "\"$versionId-$totalLength\"",
            )

        if (rangeHeader.isNullOrBlank()) {
            baseHeaders["Content-Length"] = totalLength.toString()
            return try {
                WebResourceResponse(mime, null, 200, "OK", baseHeaders, RangeInputStream(file, 0L, totalLength))
            } catch (_: IOException) {
                null
            }
        }

        val range = parseRange(rangeHeader, totalLength)
        if (range == null) {
            baseHeaders["Content-Range"] = "bytes */$totalLength"
            return WebResourceResponse(
                "text/plain",
                "utf-8",
                416,
                "Range Not Satisfiable",
                baseHeaders,
                ByteArrayInputStream(ByteArray(0)),
            )
        }

        val (start, end) = range
        val chunkLength = end - start + 1L
        baseHeaders["Content-Range"] = "bytes $start-$end/$totalLength"
        baseHeaders["Content-Length"] = chunkLength.toString()

        return try {
            WebResourceResponse(
                mime,
                null,
                206,
                "Partial Content",
                baseHeaders,
                RangeInputStream(file, start, chunkLength),
            )
        } catch (_: IOException) {
            null
        }
    }

    private fun isInitialRangeRequest(header: String?): Boolean {
        if (header.isNullOrBlank()) return true
        val spec = header.trim().removePrefix("bytes=").substringBefore(',').trim()
        return spec.startsWith("0-")
    }

    private fun parseRange(
        header: String,
        totalLength: Long,
    ): Pair<Long, Long>? {
        val spec = header.trim().removePrefix("bytes=").substringBefore(',').trim()
        val dash = spec.indexOf('-')
        if (dash < 0) return null
        val startPart = spec.substring(0, dash).trim()
        val endPart = spec.substring(dash + 1).trim()

        val start: Long
        val end: Long
        if (startPart.isEmpty()) {
            val suffix = endPart.toLongOrNull() ?: return null
            if (suffix <= 0L) return null
            start = (totalLength - suffix).coerceAtLeast(0L)
            end = totalLength - 1L
        } else {
            start = startPart.toLongOrNull() ?: return null
            end =
                if (endPart.isEmpty()) {
                    totalLength - 1L
                } else {
                    (endPart.toLongOrNull() ?: return null).coerceAtMost(totalLength - 1L)
                }
        }
        if (start < 0L || start > end || start >= totalLength) return null
        return start to end
    }

    private fun trimIfNeeded() {
        val files = cachedDataFiles()
        var total = files.sumOf { it.length() }
        if (total <= MAX_CACHE_BYTES) return

        files.sortBy { it.lastModified() }
        for (file in files) {
            if (total <= TRIM_TARGET_BYTES) break
            val size = file.length()
            val id = file.name.removeSuffix(DATA_SUFFIX)
            if (file.delete()) {
                metaFile(id).delete()
                total -= size
            }
        }
    }

    private fun cachedDataFiles(): Array<File> =
        dir.listFiles { file -> file.isFile && file.name.endsWith(DATA_SUFFIX) } ?: emptyArray()

    private fun dataFile(versionId: String): File = File(dir, "$versionId$DATA_SUFFIX")

    private fun metaFile(versionId: String): File = File(dir, "$versionId$META_SUFFIX")

    private fun readMeta(versionId: String): TrackMeta {
        val file = metaFile(versionId)
        if (!file.isFile) return trackMetaMemory[versionId] ?: TrackMeta()
        return try {
            val json = JSONObject(file.readText())
            TrackMeta(
                songId = json.optString("songId", ""),
                title = json.optString("title", ""),
                artist = json.optString("artist", ""),
                versionName = json.optString("versionName", ""),
                mime = json.optString("mime", "audio/mpeg"),
                objectKey = json.optString("objectKey", ""),
            )
        } catch (_: Exception) {
            trackMetaMemory[versionId] ?: TrackMeta()
        }
    }

    private fun writeMeta(
        versionId: String,
        meta: TrackMeta,
    ) {
        try {
            val json =
                JSONObject().apply {
                    put("songId", meta.songId)
                    put("title", meta.title)
                    put("artist", meta.artist)
                    put("versionName", meta.versionName)
                    put("mime", meta.mime)
                    put("objectKey", meta.objectKey)
                }
            dir.mkdirs()
            metaFile(versionId).writeText(json.toString())
        } catch (_: IOException) {
            // Non-fatal: audio file itself remains playable.
        }
    }

    private fun parseAudioVersionId(url: Uri): String? {
        if (!WebDist.isSite(url)) return null
        val path = url.path.orEmpty()
        if (!path.startsWith(AUDIO_PREFIX)) return null
        val id = path.removePrefix(AUDIO_PREFIX)
        // Exclude /api/audio/{id}/download or any nested path
        if (id.isEmpty() || '/' in id || !isSafeId(id)) return null
        return id
    }

    private fun isSafeId(id: String): Boolean =
        id.isNotEmpty() && id.length <= 128 && id.all { it.isLetterOrDigit() || it == '-' || it == '_' }

    private fun extractObjectKey(signedUrl: String): String =
        Uri.parse(signedUrl).path.orEmpty().removePrefix("/")

    private fun guessAudioMime(objectKey: String): String =
        when (objectKey.substringAfterLast('.', "").lowercase()) {
            "flac" -> "audio/flac"
            "mp3" -> "audio/mpeg"
            "m4a", "aac" -> "audio/mp4"
            "ogg", "opus" -> "audio/ogg"
            "wav" -> "audio/wav"
            "webm" -> "audio/webm"
            else -> "audio/mpeg"
        }

    /** Streams a bounded byte range directly from disk without buffering the entire audio file in memory. */
    private class RangeInputStream(
        file: File,
        start: Long,
        private var remaining: Long,
    ) : InputStream() {
        private val raf = RandomAccessFile(file, "r").apply { seek(start) }

        override fun read(): Int {
            if (remaining <= 0L) return -1
            val value = raf.read()
            if (value != -1) remaining--
            return value
        }

        override fun read(
            b: ByteArray,
            off: Int,
            len: Int,
        ): Int {
            if (remaining <= 0L) return -1
            val toRead = minOf(len.toLong(), remaining).toInt()
            val count = raf.read(b, off, toRead)
            if (count > 0) remaining -= count
            return count
        }

        override fun close() {
            raf.close()
        }
    }

    private companion object {
        const val AUDIO_PREFIX = "/api/audio/"
        const val DATA_SUFFIX = ".bin"
        const val META_SUFFIX = ".meta.json"
        const val CONNECT_TIMEOUT_MS = 10_000
        const val READ_TIMEOUT_MS = 15_000
        const val STREAM_READ_TIMEOUT_MS = 60_000
        const val VALIDATE_INTERVAL_MS = 5L * 60L * 1000L
        const val MAX_CACHE_BYTES = 20L * 1024L * 1024L * 1024L
        const val TRIM_TARGET_BYTES = 18L * 1024L * 1024L * 1024L
    }
}
