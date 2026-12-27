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
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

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
 *
 * Integrity:
 * - A download is stored only if its length and MD5 (when the S3 `ETag` is one) match the response.
 * - Each S3 object gets its own data file; the metadata file, replaced atomically, names the current
 *   one. A replaced source therefore never changes the bytes under a playback in progress.
 * - The recorded size is checked whenever a playback starts. Files cached by older app versions have no
 *   recorded size; they are verified against S3 in the background.
 */
class AudioCache(
    cacheRoot: File,
) {
    private val dir = File(cacheRoot, "audio-cache").apply { mkdirs() }
    private val worker = Executors.newSingleThreadExecutor()
    private val inFlight = ConcurrentHashMap.newKeySet<String>()
    private val lastCheckedAt = ConcurrentHashMap<String, Long>()

    /** Guards the metadata, [pinned], [epoch] and the set of files in [dir]. Never held during network I/O. */
    private val lock = Any()
    private val metaMemory = HashMap<String, TrackMeta>()

    /** The file each playback started from. Later range requests must keep reading the same one. */
    private val pinned = HashMap<String, Pinned>()

    /** Incremented by [clear] so that downloads started earlier are not stored afterwards. */
    private var epoch = 0
    private var legacyCheckStarted = false

    private data class TrackMeta(
        val songId: String = "",
        val title: String = "",
        val artist: String = "",
        val versionName: String = "",
        val mime: String = "audio/mpeg",
        val objectKey: String = "",
        /** Data file name; empty for files cached by older app versions (`{versionId}.bin`). */
        val file: String = "",
        /** Verified size; 0 if the file has not been verified yet. */
        val size: Long = 0L,
    )

    private data class Pinned(
        val file: File,
        val mime: String,
    )

    private data class RemoteObject(
        val size: Long,
        val md5: String?,
    )

    init {
        enqueue { removeOrphans() }
    }

    fun respond(request: WebResourceRequest): WebResourceResponse? {
        if (!request.method.equals("GET", ignoreCase = true)) return null
        val url = request.url
        val versionId = parseAudioVersionId(url) ?: return null

        val apiUrl = url.toString()
        val cookie = CookieManager.getInstance().getCookie(apiUrl)
        val rangeHeader = request.requestHeaders["Range"] ?: request.requestHeaders["range"]
        startLegacyCheck(url, cookie)

        if (!isInitialRangeRequest(rangeHeader)) {
            // Chromium aborts when the source switches mid-stream, so a playback that started from S3
            // stays on S3, and one that started from a file stays on that file.
            val source = synchronized(lock) { pinned[versionId]?.takeIf { it.file.isFile } }
            if (source != null) return serveFile(source.file, source.mime, rangeHeader)
            if (synchronized(lock) { !currentFile(versionId).isFile }) scheduleDownload(versionId, apiUrl, cookie)
            return null
        }

        val source = synchronized(lock) { pinCurrentFile(versionId) }
        if (source == null) {
            // First play: stream via WebView immediately while caching the full track in the background.
            scheduleDownload(versionId, apiUrl, cookie)
            return null
        }
        source.file.setLastModified(System.currentTimeMillis())
        scheduleValidationIfDue(versionId, apiUrl, cookie)
        return serveFile(source.file, source.mime, rangeHeader)
    }

    /** Starts a playback from the current file, or returns null (dropping the file) if it is unusable. */
    private fun pinCurrentFile(versionId: String): Pinned? {
        val meta = readMeta(versionId)
        val file = currentFile(versionId)
        val previous = pinned.remove(versionId)
        if (previous != null && previous.file != file) previous.file.delete()

        val length = file.length()
        if (length <= 0L || (meta.size > 0L && length != meta.size)) {
            dropFile(versionId)
            return null
        }
        return Pinned(file, meta.mime).also { pinned[versionId] = it }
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
        synchronized(lock) {
            val current = readMeta(versionId)
            val updated =
                current.copy(
                    songId = songId.ifEmpty { current.songId },
                    title = title.ifEmpty { current.title },
                    artist = artist.ifEmpty { current.artist },
                    versionName = versionName.ifEmpty { current.versionName },
                )
            metaMemory[versionId] = updated
            if (updated != current && currentFile(versionId).isFile) writeMeta(versionId, updated)
        }
    }

    fun stats(): AudioCacheStats {
        val items =
            synchronized(lock) {
                cachedVersionIds().mapNotNull { id ->
                    val file = currentFile(id).takeIf { it.isFile } ?: return@mapNotNull null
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
                }
            }.sortedByDescending { it.lastUsedAt }
        return AudioCacheStats(
            bytes = items.sumOf { it.bytes },
            limitBytes = MAX_CACHE_BYTES,
            items = items,
        )
    }

    fun deleteItem(versionId: String): Boolean {
        if (!isSafeId(versionId)) return false
        lastCheckedAt.remove(versionId)
        return synchronized(lock) {
            pinned.remove(versionId)?.file?.delete()
            dropFile(versionId)
        }
    }

    fun clear() {
        lastCheckedAt.clear()
        synchronized(lock) {
            epoch++
            pinned.clear()
            metaMemory.clear()
            dir.listFiles()?.forEach { it.delete() }
        }
    }

    fun close() {
        worker.shutdown()
    }

    private fun enqueue(task: () -> Unit): Boolean =
        try {
            worker.execute(task)
            true
        } catch (_: RejectedExecutionException) {
            false
        }

    /** Runs [task] in the background unless another task for the same version is pending. */
    private fun enqueueFor(
        versionId: String,
        task: () -> Unit,
    ) {
        if (!inFlight.add(versionId)) return
        val accepted =
            enqueue {
                try {
                    task()
                } finally {
                    inFlight.remove(versionId)
                }
            }
        if (!accepted) inFlight.remove(versionId)
    }

    private fun scheduleDownload(
        versionId: String,
        apiUrl: String,
        cookie: String?,
    ) {
        val startEpoch = synchronized(lock) { epoch }
        enqueueFor(versionId) {
            resolveRedirect(apiUrl, cookie)?.let { downloadFromSignedUrl(versionId, it, startEpoch) }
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
    ) {
        val now = System.currentTimeMillis()
        if (now - (lastCheckedAt[versionId] ?: 0L) < VALIDATE_INTERVAL_MS) return
        val startEpoch = synchronized(lock) { epoch }
        enqueueFor(versionId) { validate(versionId, apiUrl, cookie, startEpoch) }
    }

    /** Returns false if the server could not be asked. */
    private fun validate(
        versionId: String,
        apiUrl: String,
        cookie: String?,
        startEpoch: Int,
    ): Boolean {
        val signedUrl = resolveRedirect(apiUrl, cookie) ?: return false
        val remoteKey = extractObjectKey(signedUrl)
        val (meta, file) = synchronized(lock) { readMeta(versionId) to currentFile(versionId) }
        val sameObject = meta.objectKey.isEmpty() || meta.objectKey == remoteKey
        if (sameObject && meta.size <= 0L) {
            // Cached by an older app version: keep the file only if it is identical to the S3 object.
            val remote = probe(signedUrl) ?: return false
            if (matches(file, remote)) {
                synchronized(lock) {
                    if (epoch == startEpoch && currentFile(versionId) == file && file.isFile) {
                        saveMeta(versionId, readMeta(versionId).copy(objectKey = remoteKey, size = remote.size))
                    }
                }
            } else {
                downloadFromSignedUrl(versionId, signedUrl, startEpoch)
            }
        } else if (!sameObject) {
            downloadFromSignedUrl(versionId, signedUrl, startEpoch)
        }
        lastCheckedAt[versionId] = System.currentTimeMillis()
        return true
    }

    /** Once per launch, verifies files cached by older app versions, one at a time behind other work. */
    private fun startLegacyCheck(
        url: Uri,
        cookie: String?,
    ) {
        synchronized(lock) {
            if (legacyCheckStarted) return
            legacyCheckStarted = true
        }
        enqueue {
            val ids =
                synchronized(lock) {
                    cachedVersionIds().filter { readMeta(it).size <= 0L && currentFile(it).isFile }
                }
            checkNextLegacy(ArrayDeque(ids), url, cookie, failures = 0)
        }
    }

    private fun checkNextLegacy(
        ids: ArrayDeque<String>,
        url: Uri,
        cookie: String?,
        failures: Int,
    ) {
        // Probably offline or signed out; the rest is checked when played or on the next launch.
        if (failures >= MAX_LEGACY_CHECK_FAILURES) return
        val id = ids.removeFirstOrNull() ?: return
        val startEpoch =
            synchronized(lock) { epoch.takeIf { readMeta(id).size <= 0L && currentFile(id).isFile } }
        var failed = false
        if (startEpoch != null && inFlight.add(id)) {
            try {
                val apiUrl = url.buildUpon().path(AUDIO_PREFIX + id).clearQuery().build().toString()
                failed = !validate(id, apiUrl, cookie, startEpoch)
            } finally {
                inFlight.remove(id)
            }
        }
        enqueue { checkNextLegacy(ids, url, cookie, if (failed) failures + 1 else 0) }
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

    /** Reads the size and MD5 of an S3 object without downloading it (the URL is signed for GET only). */
    private fun probe(signedUrl: String): RemoteObject? {
        var connection: HttpURLConnection? = null
        return try {
            connection = openSignedUrl(signedUrl).apply { setRequestProperty("Range", "bytes=0-0") }
            if (connection.responseCode != HttpURLConnection.HTTP_PARTIAL) return null
            val size =
                connection
                    .getHeaderField("Content-Range")
                    ?.substringAfterLast('/')
                    ?.toLongOrNull() ?: return null
            RemoteObject(size, parseMd5(connection.getHeaderField("ETag")))
        } catch (_: IOException) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun openSignedUrl(signedUrl: String): HttpURLConnection =
        (URL(signedUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = STREAM_READ_TIMEOUT_MS
            // Transparent gzip would hide Content-Length and change the bytes being hashed.
            setRequestProperty("Accept-Encoding", "identity")
        }

    private fun matches(
        file: File,
        remote: RemoteObject,
    ): Boolean {
        if (file.length() != remote.size) return false
        if (remote.md5 == null) return true
        return try {
            val digest = MessageDigest.getInstance("MD5")
            file.inputStream().use { input -> copy(input, digest) { _, _ -> } }
            digest.hex() == remote.md5
        } catch (_: IOException) {
            false
        }
    }

    private inline fun copy(
        input: InputStream,
        digest: MessageDigest,
        write: (ByteArray, Int) -> Unit,
    ): Long {
        val buffer = ByteArray(32 * 1024)
        var total = 0L
        while (true) {
            val read = input.read(buffer)
            if (read <= 0) return total
            digest.update(buffer, 0, read)
            write(buffer, read)
            total += read
        }
    }

    private fun downloadFromSignedUrl(
        versionId: String,
        signedUrl: String,
        startEpoch: Int,
    ) {
        val objectKey = extractObjectKey(signedUrl)
        var tmp: File? = null
        var connection: HttpURLConnection? = null
        try {
            connection = openSignedUrl(signedUrl)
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
            val expectedMd5 = parseMd5(connection.getHeaderField("ETag"))
            // Nothing to verify the download against.
            if (expectedLength <= 0L && expectedMd5 == null) return

            dir.mkdirs()
            tmp = File.createTempFile("audio-", TMP_SUFFIX, dir)
            val digest = MessageDigest.getInstance("MD5")
            val downloaded =
                connection.inputStream.use { input ->
                    FileOutputStream(tmp).use { output ->
                        val total = copy(input, digest) { buffer, count -> output.write(buffer, 0, count) }
                        // Reach the disk before the metadata declares this file valid.
                        output.fd.sync()
                        total
                    }
                }
            if (downloaded <= 0L) return
            if (expectedLength > 0L && downloaded != expectedLength) return
            if (expectedMd5 != null && digest.hex() != expectedMd5) return

            val stored =
                synchronized(lock) {
                    epoch == startEpoch && store(versionId, tmp, contentType, objectKey, downloaded)
                }
            if (!stored) return
            lastCheckedAt[versionId] = System.currentTimeMillis()
            trimIfNeeded()
        } catch (_: IOException) {
            // The track is downloaded again on its next play.
        } finally {
            tmp?.delete()
            connection?.disconnect()
        }
    }

    /** Makes a verified download the current file. A crash at any point leaves the old or the new one. */
    private fun store(
        versionId: String,
        tmp: File,
        mime: String,
        objectKey: String,
        size: Long,
    ): Boolean {
        val previous = currentFile(versionId)
        val target = File(dir, "$versionId.${objectKeyHash(objectKey)}$DATA_SUFFIX")
        if (!tmp.renameTo(target)) return false
        val updated =
            readMeta(versionId).copy(mime = mime, objectKey = objectKey, file = target.name, size = size)
        if (!saveMeta(versionId, updated)) {
            if (target != previous) target.delete()
            return false
        }
        // A playback in progress keeps its file until the next playback starts.
        if (previous != target && pinned[versionId]?.file != previous) previous.delete()
        return true
    }

    private fun serveFile(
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
                "ETag" to "\"${file.name}-$totalLength\"",
            )

        if (rangeHeader.isNullOrBlank()) {
            baseHeaders["Content-Length"] = totalLength.toString()
            return try {
                WebResourceResponse(mime, null, 200, "OK", baseHeaders, RangeInputStream(file, totalLength))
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
                RangeInputStream(file, end + 1L),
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
        synchronized(lock) {
            val files = dataFiles()
            var total = files.sumOf { it.length() }
            if (total <= MAX_CACHE_BYTES) return

            files.sortBy { it.lastModified() }
            for (file in files) {
                if (total <= TRIM_TARGET_BYTES) break
                val size = file.length()
                val id = versionIdOf(file)
                val deleted = if (file == currentFile(id)) dropFile(id) else file.delete()
                if (deleted) total -= size
            }
        }
    }

    /** Removes unfinished downloads and data files that no metadata refers to, left by a killed process. */
    private fun removeOrphans() {
        synchronized(lock) {
            dir.listFiles()?.forEach { if (it.name.endsWith(TMP_SUFFIX)) it.delete() }
            for (file in dataFiles()) {
                val id = versionIdOf(file)
                if (file != currentFile(id) && file != pinned[id]?.file) file.delete()
            }
        }
    }

    private fun dataFiles(): Array<File> =
        dir.listFiles { file -> file.isFile && file.name.endsWith(DATA_SUFFIX) } ?: emptyArray()

    private fun cachedVersionIds(): List<String> = dataFiles().map(::versionIdOf).distinct()

    /** Version ids never contain a dot. */
    private fun versionIdOf(file: File): String = file.name.substringBefore('.')

    private fun currentFile(versionId: String): File =
        File(dir, readMeta(versionId).file.ifEmpty { "$versionId$DATA_SUFFIX" })

    private fun metaFile(versionId: String): File = File(dir, "$versionId$META_SUFFIX")

    /** Forgets the current file but keeps the display metadata in memory for a later download. */
    private fun dropFile(versionId: String): Boolean {
        val removed = currentFile(versionId).delete()
        metaFile(versionId).delete()
        val meta = readMeta(versionId)
        metaMemory[versionId] =
            TrackMeta(
                songId = meta.songId,
                title = meta.title,
                artist = meta.artist,
                versionName = meta.versionName,
            )
        return removed
    }

    private fun readMeta(versionId: String): TrackMeta = metaMemory.getOrPut(versionId) { loadMeta(versionId) }

    private fun loadMeta(versionId: String): TrackMeta {
        val file = metaFile(versionId)
        if (!file.isFile) return TrackMeta()
        return try {
            val json = JSONObject(file.readText())
            TrackMeta(
                songId = json.optString("songId", ""),
                title = json.optString("title", ""),
                artist = json.optString("artist", ""),
                versionName = json.optString("versionName", ""),
                mime = json.optString("mime", "audio/mpeg"),
                objectKey = json.optString("objectKey", ""),
                file = json.optString("file", ""),
                size = json.optLong("size", 0L),
            )
        } catch (_: Exception) {
            TrackMeta()
        }
    }

    private fun saveMeta(
        versionId: String,
        meta: TrackMeta,
    ): Boolean = writeMeta(versionId, meta).also { if (it) metaMemory[versionId] = meta }

    /** Replaces the metadata file atomically. */
    private fun writeMeta(
        versionId: String,
        meta: TrackMeta,
    ): Boolean {
        val tmp = File(dir, "$versionId$META_SUFFIX$TMP_SUFFIX")
        return try {
            val json =
                JSONObject().apply {
                    put("songId", meta.songId)
                    put("title", meta.title)
                    put("artist", meta.artist)
                    put("versionName", meta.versionName)
                    put("mime", meta.mime)
                    put("objectKey", meta.objectKey)
                    put("file", meta.file)
                    put("size", meta.size)
                }
            dir.mkdirs()
            FileOutputStream(tmp).use { output ->
                output.write(json.toString().toByteArray())
                output.fd.sync()
            }
            tmp.renameTo(metaFile(versionId))
        } catch (_: IOException) {
            tmp.delete()
            false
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

    private fun objectKeyHash(objectKey: String): String =
        MessageDigest.getInstance("SHA-256").digest(objectKey.toByteArray()).toHex().take(16)

    /** The ETag of a single-part upload is the MD5 of its content; multipart ETags contain a dash. */
    private fun parseMd5(etag: String?): String? =
        etag
            ?.removePrefix("W/")
            ?.trim('"')
            ?.lowercase()
            ?.takeIf { it.length == 32 && it.all { char -> char in '0'..'9' || char in 'a'..'f' } }

    private fun MessageDigest.hex(): String = digest().toHex()

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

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

    /**
     * Streams a file from byte 0 up to [limit] (exclusive) without buffering it in memory.
     *
     * Must not be pre-seeked to the range start: for intercepted requests carrying a `Range` header,
     * WebView itself calls [skip] with the range start before reading. Seeking here as well would apply
     * the offset twice. [available] is measured from the current position, which WebView uses to
     * validate the range and to size its reads.
     */
    private class RangeInputStream(
        file: File,
        private val limit: Long,
    ) : InputStream() {
        private val raf = RandomAccessFile(file, "r")

        private fun remaining(): Long = (limit - raf.filePointer).coerceAtLeast(0L)

        override fun available(): Int = remaining().coerceAtMost(Int.MAX_VALUE.toLong()).toInt()

        override fun skip(n: Long): Long {
            val count = n.coerceIn(0L, remaining())
            raf.seek(raf.filePointer + count)
            return count
        }

        override fun read(): Int = if (remaining() <= 0L) -1 else raf.read()

        override fun read(
            b: ByteArray,
            off: Int,
            len: Int,
        ): Int {
            if (len == 0) return 0
            val toRead = minOf(len.toLong(), remaining()).toInt()
            return if (toRead == 0) -1 else raf.read(b, off, toRead)
        }

        override fun close() {
            raf.close()
        }
    }

    private companion object {
        const val AUDIO_PREFIX = "/api/audio/"
        const val DATA_SUFFIX = ".bin"
        const val META_SUFFIX = ".meta.json"
        const val TMP_SUFFIX = ".tmp"
        const val MAX_LEGACY_CHECK_FAILURES = 3
        const val CONNECT_TIMEOUT_MS = 10_000
        const val READ_TIMEOUT_MS = 15_000
        const val STREAM_READ_TIMEOUT_MS = 60_000
        const val VALIDATE_INTERVAL_MS = 5L * 60L * 1000L
        const val MAX_CACHE_BYTES = 20L * 1024L * 1024L * 1024L
        const val TRIM_TARGET_BYTES = 18L * 1024L * 1024L * 1024L
    }
}
