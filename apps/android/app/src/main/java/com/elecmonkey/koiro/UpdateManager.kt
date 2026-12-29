package com.elecmonkey.koiro

import android.content.Context
import android.content.res.AssetManager
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class UpdateState(
    val status: String,
    val currentVersion: String,
    val pendingVersion: String,
    val shellVersion: Int,
    val message: String = "",
) {
    fun toJson(): String =
        JSONObject()
            .apply {
                put("status", status)
                put("currentVersion", currentVersion)
                put("pendingVersion", pendingVersion)
                put("shellVersion", shellVersion)
                put("message", message)
            }.toString()
}

/**
 * Manages differential OTA frontend updates from `https://koiro.elecmonkey.com/android-ota/`.
 *
 * - Downloads only files whose path/SHA-256 differ from the APK's bundled `assets/dist/manifest.json`
 *   (skipping unchanged `.woff2` fonts so typical updates transfer only a few hundred KB).
 * - Automatically applies a downloaded pending bundle on the next cold start, or immediately when
 *   the user taps "立即更新" (reloading the WebView without killing the native process).
 * - Runs a 5-second health watchdog after activating a new bundle and rolls back automatically if
 *   the frontend fails to call `markBundleHealthy()`.
 * - Keeps at most 2 bundle directories on disk (active + previous fallback) and purges stale OTA
 *   bundles whenever a newer APK is installed.
 */
class UpdateManager(
    context: Context,
    private val assets: AssetManager,
    private val onStateChanged: (UpdateState) -> Unit,
    private val onReloadRequested: () -> Unit,
) {
    private data class BundleManifest(
        val version: String,
        val builtAt: Long,
        val minShellVersion: Int,
        val files: Map<String, String>,
    )

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val otaRoot = File(context.filesDir, "ota").apply { mkdirs() }
    private val bundlesDir = File(otaRoot, "bundles").apply { mkdirs() }
    private val worker = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val checkInProgress = AtomicBoolean(false)

    private val bundled: BundleManifest = readBundledManifest()
    private val lock = Any()

    @Volatile
    private var activeVersion: String? = null

    @Volatile
    private var activeBuiltAt: Long = bundled.builtAt

    @Volatile
    private var previousVersion: String? = null

    @Volatile
    private var pendingVersion: String? = null

    @Volatile
    private var pendingBuiltAt: Long = 0L

    @Volatile
    private var needsHealthCheck: Boolean = false

    @Volatile
    private var status: String = STATUS_IDLE

    @Volatile
    private var statusMessage: String = ""

    private var watchdogRunnable: Runnable? = null

    init {
        initializeStateOnStartup()
    }

    /** Returns the active OTA bundle directory, or null when running the APK's built-in dist. */
    fun activeBundleDir(): File? {
        val version = activeVersion ?: return null
        val dir = bundleDir(version)
        return dir.takeIf { it.isDirectory && File(it, "index.html").isFile }
    }

    fun currentState(): UpdateState =
        UpdateState(
            status = status,
            currentVersion = activeVersion ?: bundled.version,
            pendingVersion = pendingVersion.orEmpty(),
            shellVersion = SHELL_VERSION,
            message = statusMessage,
        )

    /** Starts the 5-second rollback timer if the currently loaded bundle has not been verified yet. */
    fun startHealthWatchdogIfNeeded() {
        if (!needsHealthCheck || activeVersion == null) return
        val versionToWatch = activeVersion ?: return
        mainHandler.post {
            cancelWatchdog()
            val runnable =
                Runnable {
                    if (needsHealthCheck && activeVersion == versionToWatch) {
                        rollbackUnhealthyBundle(versionToWatch)
                    }
                }
            watchdogRunnable = runnable
            mainHandler.postDelayed(runnable, HEALTH_TIMEOUT_MS)
        }
    }

    /** Called by the frontend right after React mounts cleanly. */
    fun markBundleHealthy() {
        val wasUnverified = needsHealthCheck
        needsHealthCheck = false
        mainHandler.post { cancelWatchdog() }
        if (wasUnverified) {
            worker.execute { cleanupOldBundles() }
        }
    }

    /** Activates a downloaded pending update and asks MainActivity to reload the WebView. */
    fun applyPendingUpdate(): Boolean {
        val nextVersion: String
        val nextBuiltAt: Long
        synchronized(lock) {
            val candidate = pendingVersion ?: return false
            val dir = bundleDir(candidate)
            if (!dir.isDirectory || !File(dir, "index.html").isFile) {
                pendingVersion = null
                pendingBuiltAt = 0L
                savePrefs()
                updateStatus(STATUS_IDLE, "")
                return false
            }
            nextVersion = candidate
            nextBuiltAt = pendingBuiltAt
            if (activeVersion != null && activeVersion != nextVersion) {
                previousVersion = activeVersion
            }
            activeVersion = nextVersion
            activeBuiltAt = nextBuiltAt
            pendingVersion = null
            pendingBuiltAt = 0L
            needsHealthCheck = true
            savePrefs()
        }
        updateStatus(STATUS_IDLE, "")
        startHealthWatchdogIfNeeded()
        mainHandler.post { onReloadRequested() }
        return true
    }

    /** Checks remote manifest and silently downloads any changed files in the background. */
    fun checkForUpdates(
        manual: Boolean,
        onComplete: ((UpdateState) -> Unit)? = null,
    ) {
        if (worker.isShutdown) {
            onComplete?.invoke(currentState())
            return
        }
        if (!checkInProgress.compareAndSet(false, true)) {
            onComplete?.invoke(currentState())
            return
        }

        if (manual) {
            updateStatus(STATUS_CHECKING, "")
        }

        worker.execute {
            try {
                performCheckAndDownload(manual)
            } finally {
                checkInProgress.set(false)
                onComplete?.invoke(currentState())
            }
        }
    }

    fun close() {
        mainHandler.post { cancelWatchdog() }
        worker.shutdown()
    }

    private fun initializeStateOnStartup() {
        val savedBundledBuiltAt = prefs.getLong(KEY_BUNDLED_BUILT_AT, 0L)
        val savedActive = prefs.getString(KEY_ACTIVE_VERSION, null)
        val savedActiveBuiltAt = prefs.getLong(KEY_ACTIVE_BUILT_AT, 0L)
        val savedPrevious = prefs.getString(KEY_PREVIOUS_VERSION, null)
        val savedPending = prefs.getString(KEY_PENDING_VERSION, null)
        val savedPendingBuiltAt = prefs.getLong(KEY_PENDING_BUILT_AT, 0L)
        val blacklist = blacklistedVersions()

        // If a newer APK was installed, discard older OTA bundles so the user never runs stale code.
        if (bundled.builtAt > savedBundledBuiltAt) {
            activeVersion = savedActive?.takeIf { savedActiveBuiltAt > bundled.builtAt && it !in blacklist && isValidBundle(it) }
            activeBuiltAt = if (activeVersion != null) savedActiveBuiltAt else bundled.builtAt
            previousVersion = null
            pendingVersion = savedPending?.takeIf { savedPendingBuiltAt > bundled.builtAt && it !in blacklist && isValidBundle(it) }
            pendingBuiltAt = if (pendingVersion != null) savedPendingBuiltAt else 0L
            prefs.edit().putLong(KEY_BUNDLED_BUILT_AT, bundled.builtAt).apply()
            savePrefs()
            cleanupOldBundles()
        } else {
            activeVersion = savedActive?.takeIf { it !in blacklist && isValidBundle(it) }
            activeBuiltAt = if (activeVersion != null) savedActiveBuiltAt else bundled.builtAt
            previousVersion = savedPrevious?.takeIf { it != activeVersion && it !in blacklist && isValidBundle(it) }
            pendingVersion = savedPending?.takeIf { it != activeVersion && it !in blacklist && isValidBundle(it) }
            pendingBuiltAt = if (pendingVersion != null) savedPendingBuiltAt else 0L
        }

        // Auto-apply a previously downloaded pending bundle on cold start.
        val readyOnColdStart = pendingVersion
        if (readyOnColdStart != null && isValidBundle(readyOnColdStart)) {
            if (activeVersion != null && activeVersion != readyOnColdStart) {
                previousVersion = activeVersion
            }
            activeVersion = readyOnColdStart
            activeBuiltAt = pendingBuiltAt
            pendingVersion = null
            pendingBuiltAt = 0L
            needsHealthCheck = true
            savePrefs()
        }
    }

    private fun performCheckAndDownload(manual: Boolean) {
        val remote = fetchRemoteManifest()
        if (remote == null) {
            if (manual) {
                updateStatus(STATUS_ERROR, "无法检查更新，请检查网络连接")
            }
            return
        }

        if (remote.minShellVersion > SHELL_VERSION) {
            updateStatus(STATUS_REQUIRES_APK, "有新版本客户端，请更新 APK")
            return
        }

        val currentVer = activeVersion ?: bundled.version
        if (remote.version == currentVer || remote.builtAt <= activeBuiltAt) {
            if (manual) {
                updateStatus(STATUS_UP_TO_DATE, "当前已是最新版本")
            }
            return
        }

        if (remote.version in blacklistedVersions()) {
            if (manual) {
                updateStatus(STATUS_UP_TO_DATE, "当前已是最新版本")
            }
            return
        }

        if (remote.version == pendingVersion && isValidBundle(remote.version)) {
            updateStatus(STATUS_READY, "")
            return
        }

        updateStatus(STATUS_DOWNLOADING, "")
        val ok = downloadDifferentialBundle(remote)
        if (!ok) {
            if (manual) {
                updateStatus(STATUS_ERROR, "更新包下载失败，请稍后重试")
            } else {
                updateStatus(STATUS_IDLE, "")
            }
            return
        }

        synchronized(lock) {
            pendingVersion = remote.version
            pendingBuiltAt = remote.builtAt
            savePrefs()
        }
        updateStatus(STATUS_READY, "")
    }

    private fun downloadDifferentialBundle(remote: BundleManifest): Boolean {
        val tmpDir = File(otaRoot, "tmp-${remote.version}")
        if (tmpDir.exists()) tmpDir.deleteRecursively()
        tmpDir.mkdirs()

        val activeDir = activeBundleDir()

        try {
            for ((relPath, expectedSha) in remote.files) {
                if (!isSafeRelativePath(relPath)) return false

                // Unchanged files already bundled inside the APK do not need to be downloaded;
                // WebDist falls back to assets/dist automatically.
                if (bundled.files[relPath] == expectedSha) {
                    continue
                }

                val dest = File(tmpDir, relPath)
                dest.parentFile?.mkdirs()

                // Reuse unchanged files from the currently active OTA bundle without network traffic.
                val existing = activeDir?.let { File(it, relPath) }
                if (existing != null && existing.isFile && sha256File(existing) == expectedSha) {
                    existing.copyTo(dest, overwrite = true)
                    continue
                }

                if (!downloadAndVerifyFile("$OTA_BASE_URL/$relPath", dest, expectedSha)) {
                    tmpDir.deleteRecursively()
                    return false
                }
            }

            // Persist manifest inside the bundle directory for inspection / validity checks.
            val manifestJson =
                JSONObject().apply {
                    put("version", remote.version)
                    put("builtAt", remote.builtAt)
                    put("minShellVersion", remote.minShellVersion)
                }
            File(tmpDir, "manifest.json").writeText(manifestJson.toString())

            val finalDir = bundleDir(remote.version)
            if (finalDir.exists()) finalDir.deleteRecursively()
            if (!tmpDir.renameTo(finalDir)) {
                tmpDir.deleteRecursively()
                return false
            }
            return true
        } catch (_: IOException) {
            tmpDir.deleteRecursively()
            return false
        }
    }

    private fun fetchRemoteManifest(): BundleManifest? {
        var connection: HttpURLConnection? = null
        return try {
            connection =
                (URL("$OTA_BASE_URL/manifest.json").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    useCaches = false
                    setRequestProperty("Cache-Control", "no-cache")
                }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            parseManifest(body)
        } catch (_: Exception) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun downloadAndVerifyFile(
        urlString: String,
        dest: File,
        expectedSha: String,
    ): Boolean {
        var connection: HttpURLConnection? = null
        return try {
            connection =
                (URL(urlString).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = FILE_READ_TIMEOUT_MS
                    instanceFollowRedirects = true
                }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return false

            val digest = MessageDigest.getInstance("SHA-256")
            connection.inputStream.use { input ->
                FileOutputStream(dest).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        digest.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                }
            }
            toHex(digest.digest()) == expectedSha
        } catch (_: Exception) {
            false
        } finally {
            connection?.disconnect()
        }
    }

    private fun rollbackUnhealthyBundle(badVersion: String) {
        synchronized(lock) {
            val blacklist = blacklistedVersions().toMutableSet()
            blacklist.add(badVersion)
            prefs.edit().putStringSet(KEY_BLACKLIST, blacklist).apply()

            val fallback = previousVersion?.takeIf { it != badVersion && it !in blacklist && isValidBundle(it) }
            activeVersion = fallback
            activeBuiltAt = if (fallback != null) readBundleBuiltAt(fallback) else bundled.builtAt
            previousVersion = null
            needsHealthCheck = false
            savePrefs()
        }
        worker.execute {
            bundleDir(badVersion).deleteRecursively()
            cleanupOldBundles()
        }
        updateStatus(STATUS_IDLE, "")
        onReloadRequested()
    }

    private fun cleanupOldBundles() {
        val keep = setOfNotNull(activeVersion, previousVersion, pendingVersion)
        bundlesDir.listFiles()?.forEach { child ->
            if (child.name !in keep) {
                child.deleteRecursively()
            }
        }
        otaRoot.listFiles()?.forEach { child ->
            if (child.name.startsWith("tmp-")) {
                child.deleteRecursively()
            }
        }
    }

    private fun readBundledManifest(): BundleManifest =
        try {
            val text = assets.open("dist/manifest.json").bufferedReader().use { it.readText() }
            parseManifest(text) ?: BundleManifest("bundled", 0L, SHELL_VERSION, emptyMap())
        } catch (_: Exception) {
            BundleManifest("bundled", 0L, SHELL_VERSION, emptyMap())
        }

    private fun parseManifest(raw: String): BundleManifest? {
        return try {
            val json = JSONObject(raw)
            val version = json.optString("version", "").trim()
            if (version.isEmpty() || !isSafeVersionName(version)) return null
            val builtAt = json.optLong("builtAt", 0L)
            val minShell = json.optInt("minShellVersion", 1)
            val filesObj = json.optJSONObject("files") ?: return null
            val files = mutableMapOf<String, String>()
            val keys = filesObj.keys()
            while (keys.hasNext()) {
                val path = keys.next()
                val entry = filesObj.optJSONObject(path) ?: continue
                val sha = entry.optString("sha256", "").lowercase()
                if (sha.length == 64) {
                    files[path] = sha
                }
            }
            if (!files.containsKey("index.html")) return null
            BundleManifest(version, builtAt, minShell, files)
        } catch (_: Exception) {
            null
        }
    }

    private fun readBundleBuiltAt(version: String): Long =
        try {
            val file = File(bundleDir(version), "manifest.json")
            JSONObject(file.readText()).optLong("builtAt", bundled.builtAt)
        } catch (_: Exception) {
            bundled.builtAt
        }

    private fun isValidBundle(version: String): Boolean {
        val dir = bundleDir(version)
        return dir.isDirectory && File(dir, "index.html").isFile
    }

    private fun bundleDir(version: String): File = File(bundlesDir, version)

    private fun blacklistedVersions(): Set<String> = prefs.getStringSet(KEY_BLACKLIST, emptySet()) ?: emptySet()

    private fun savePrefs() {
        prefs
            .edit()
            .putString(KEY_ACTIVE_VERSION, activeVersion)
            .putLong(KEY_ACTIVE_BUILT_AT, activeBuiltAt)
            .putString(KEY_PREVIOUS_VERSION, previousVersion)
            .putString(KEY_PENDING_VERSION, pendingVersion)
            .putLong(KEY_PENDING_BUILT_AT, pendingBuiltAt)
            .apply()
    }

    private fun updateStatus(
        nextStatus: String,
        nextMessage: String,
    ) {
        status = nextStatus
        statusMessage = nextMessage
        val snapshot = currentState()
        mainHandler.post { onStateChanged(snapshot) }
    }

    private fun cancelWatchdog() {
        watchdogRunnable?.let { mainHandler.removeCallbacks(it) }
        watchdogRunnable = null
    }

    private fun isSafeVersionName(version: String): Boolean =
        version.length <= 64 && version.all { it.isLetterOrDigit() || it == '-' || it == '_' || it == '.' }

    private fun isSafeRelativePath(path: String): Boolean =
        path.isNotEmpty() && !path.startsWith("/") && !path.contains("..") && !path.contains("\\")

    private fun sha256File(file: File): String? =
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            FileInputStream(file).use { input ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read <= 0) break
                    digest.update(buffer, 0, read)
                }
            }
            toHex(digest.digest())
        } catch (_: IOException) {
            null
        }

    private fun toHex(bytes: ByteArray): String =
        buildString(bytes.size * 2) {
            for (byte in bytes) {
                append(HEX[(byte.toInt() ushr 4) and 0x0F])
                append(HEX[byte.toInt() and 0x0F])
            }
        }

    companion object {
        /** Increment when adding new native bridge APIs required by newer frontend bundles. */
        const val SHELL_VERSION = 2

        private const val OTA_BASE_URL = "https://koiro.elecmonkey.com/android-ota"
        private const val PREFS_NAME = "koiro_ota"
        private const val KEY_BUNDLED_BUILT_AT = "bundled_built_at"
        private const val KEY_ACTIVE_VERSION = "active_version"
        private const val KEY_ACTIVE_BUILT_AT = "active_built_at"
        private const val KEY_PREVIOUS_VERSION = "previous_version"
        private const val KEY_PENDING_VERSION = "pending_version"
        private const val KEY_PENDING_BUILT_AT = "pending_built_at"
        private const val KEY_BLACKLIST = "blacklist"

        const val STATUS_IDLE = "idle"
        const val STATUS_CHECKING = "checking"
        const val STATUS_DOWNLOADING = "downloading"
        const val STATUS_READY = "ready"
        const val STATUS_UP_TO_DATE = "upToDate"
        const val STATUS_REQUIRES_APK = "requiresApk"
        const val STATUS_ERROR = "error"

        private const val CONNECT_TIMEOUT_MS = 10_000
        private const val READ_TIMEOUT_MS = 15_000
        private const val FILE_READ_TIMEOUT_MS = 30_000
        private const val HEALTH_TIMEOUT_MS = 5_000L
        private const val HEX = "0123456789abcdef"
    }
}
