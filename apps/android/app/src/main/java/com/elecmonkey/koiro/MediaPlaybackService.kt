package com.elecmonkey.koiro

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.io.File
import java.util.concurrent.Executors

data class MediaSessionSnapshot(
    val title: String,
    val artist: String,
    val album: String,
    val coverUrl: String,
    val state: String,
    val positionMs: Long,
    val durationMs: Long,
)

/**
 * Foreground service hosting an Android Framework [MediaSession] and [Notification.MediaStyle]
 * card so Koiro appears in Quick Settings, lock screen media controls, and Bluetooth/headset
 * transport controls without pulling in AndroidX dependencies.
 *
 * Audio decoding stays inside the WebView `<audio>` element (reusing [AudioCache]); transport
 * commands from SystemUI / headsets are forwarded back to the WebView via [commandListener].
 */
class MediaPlaybackService : Service() {
    private lateinit var mediaSession: MediaSession
    private lateinit var notificationManager: NotificationManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val artWorker = Executors.newSingleThreadExecutor()

    private var inForeground = false
    private var lastSnapshot: MediaSessionSnapshot? = null
    private var requestedCoverUrl: String = ""
    private var loadedCoverUrl: String = ""
    private var loadedCoverBitmap: Bitmap? = null

    private val becomingNoisyReceiver =
        object : BroadcastReceiver() {
            override fun onReceive(
                context: Context,
                intent: Intent,
            ) {
                if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                    if (lastSnapshot?.state == STATE_PLAYING) {
                        commandListener?.invoke(CMD_PAUSE, 0L)
                    }
                }
            }
        }

    override fun onCreate() {
        super.onCreate()
        instance = this
        notificationManager = getSystemService(NotificationManager::class.java)
        ensureChannel()

        mediaSession =
            MediaSession(this, "KoiroMediaSession").apply {
                setSessionActivity(contentPendingIntent())
                setCallback(
                    object : MediaSession.Callback() {
                        override fun onPlay() {
                            commandListener?.invoke(CMD_PLAY, 0L)
                        }

                        override fun onPause() {
                            commandListener?.invoke(CMD_PAUSE, 0L)
                        }

                        override fun onStop() {
                            commandListener?.invoke(CMD_STOP, 0L)
                            stopAndRemove()
                        }

                        override fun onSeekTo(pos: Long) {
                            commandListener?.invoke(CMD_SEEK, pos.coerceAtLeast(0L))
                        }
                    },
                )
            }

        registerReceiver(
            becomingNoisyReceiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            Context.RECEIVER_NOT_EXPORTED,
        )
    }

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        if (intent?.action == ACTION_STOP) {
            commandListener?.invoke(CMD_STOP, 0L)
            stopAndRemove()
            return START_NOT_STICKY
        }

        val snapshot = latestSnapshot
        if (snapshot == null || snapshot.state == STATE_STOPPED || snapshot.title.isEmpty()) {
            // Satisfy Android's startForegroundService() contract before stopping immediately.
            val placeholder =
                Notification
                    .Builder(this, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_koiro)
                    .setContentTitle(getString(R.string.app_name))
                    .setOnlyAlertOnce(true)
                    .build()
            startForeground(
                NOTIFICATION_ID,
                placeholder,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
            )
            inForeground = true
            stopAndRemove()
            return START_NOT_STICKY
        }

        applySnapshot(snapshot, requireForeground = true)
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        stopAndRemove()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        try {
            unregisterReceiver(becomingNoisyReceiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered.
        }
        artWorker.shutdownNow()
        mainHandler.removeCallbacksAndMessages(null)
        mediaSession.isActive = false
        mediaSession.release()
        super.onDestroy()
    }

    private fun applySnapshot(
        snapshot: MediaSessionSnapshot,
        requireForeground: Boolean,
    ) {
        lastSnapshot = snapshot

        if (snapshot.coverUrl != requestedCoverUrl) {
            requestedCoverUrl = snapshot.coverUrl
            if (loadedCoverUrl != snapshot.coverUrl) {
                loadedCoverUrl = ""
                loadedCoverBitmap = null
            }
            if (snapshot.coverUrl.isNotEmpty()) {
                loadArtworkAsync(snapshot.coverUrl)
            }
        }

        updateSessionAndNotification(snapshot, requireForeground)
    }

    private fun updateSessionAndNotification(
        snapshot: MediaSessionSnapshot,
        requireForeground: Boolean,
    ) {
        val artist = snapshot.artist.ifEmpty { getString(R.string.app_name) }
        val artwork = if (loadedCoverUrl == snapshot.coverUrl) loadedCoverBitmap else null
        val metadataBuilder =
            MediaMetadata
                .Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, snapshot.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
        if (snapshot.album.isNotEmpty()) {
            metadataBuilder.putString(MediaMetadata.METADATA_KEY_ALBUM, snapshot.album)
        }
        if (snapshot.durationMs > 0L) {
            metadataBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, snapshot.durationMs)
        }
        if (artwork != null) {
            metadataBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork)
        }
        mediaSession.setMetadata(metadataBuilder.build())

        val isPlaying = snapshot.state == STATE_PLAYING
        val pbState =
            when (snapshot.state) {
                STATE_PLAYING -> PlaybackState.STATE_PLAYING
                STATE_BUFFERING -> PlaybackState.STATE_BUFFERING
                STATE_PAUSED -> PlaybackState.STATE_PAUSED
                else -> PlaybackState.STATE_STOPPED
            }
        var actions = PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP
        actions = actions or if (isPlaying) PlaybackState.ACTION_PAUSE else PlaybackState.ACTION_PLAY
        if (snapshot.durationMs > 0L) {
            actions = actions or PlaybackState.ACTION_SEEK_TO
        }
        val playbackState =
            PlaybackState
                .Builder()
                .setActions(actions)
                .setState(pbState, snapshot.positionMs.coerceAtLeast(0L), if (isPlaying) 1.0f else 0.0f)
                .build()
        mediaSession.setPlaybackState(playbackState)
        mediaSession.isActive = true

        val builder =
            Notification
                .Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_koiro)
                .setContentTitle(snapshot.title)
                .setContentText(artist)
                .setContentIntent(contentPendingIntent())
                .setDeleteIntent(stopPendingIntent())
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(isPlaying)
                .setOnlyAlertOnce(true)
                .setStyle(Notification.MediaStyle().setMediaSession(mediaSession.sessionToken))
        if (snapshot.album.isNotEmpty()) {
            builder.setSubText(snapshot.album)
        }
        if (artwork != null) {
            builder.setLargeIcon(artwork)
        }

        val notification = builder.build()
        if (requireForeground || !inForeground) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
            )
            inForeground = true
        } else {
            notificationManager.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun loadArtworkAsync(coverUrl: String) {
        if (artWorker.isShutdown) return
        artWorker.execute {
            val file = imageCache?.getOrFetchFile(coverUrl) ?: return@execute
            val bitmap = decodeScaledBitmap(file, MAX_ARTWORK_PX) ?: return@execute
            mainHandler.post {
                if (requestedCoverUrl != coverUrl) return@post
                loadedCoverUrl = coverUrl
                loadedCoverBitmap = bitmap
                lastSnapshot?.let { current ->
                    if (current.coverUrl == coverUrl) {
                        updateSessionAndNotification(current, requireForeground = false)
                    }
                }
            }
        }
    }

    private fun decodeScaledBitmap(
        file: File,
        maxDim: Int,
    ): Bitmap? {
        val bounds =
            BitmapFactory.Options().apply {
                inJustDecodeBounds = true
            }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sampleSize = 1
        while (bounds.outWidth / (sampleSize * 2) >= maxDim && bounds.outHeight / (sampleSize * 2) >= maxDim) {
            sampleSize *= 2
        }
        val opts =
            BitmapFactory.Options().apply {
                inSampleSize = sampleSize
            }
        return BitmapFactory.decodeFile(file.absolutePath, opts)
    }

    private fun stopAndRemove() {
        latestSnapshot = null
        lastSnapshot = null
        mediaSession.isActive = false
        if (inForeground) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            inForeground = false
        } else {
            notificationManager.cancel(NOTIFICATION_ID)
        }
        stopSelf()
    }

    private fun ensureChannel() {
        if (notificationManager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel =
            NotificationChannel(CHANNEL_ID, "音乐播放", NotificationManager.IMPORTANCE_LOW).apply {
                description = "控制 Koiro 音频播放"
                setShowBadge(false)
                setSound(null, null)
            }
        notificationManager.createNotificationChannel(channel)
    }

    private fun contentPendingIntent(): PendingIntent {
        val intent =
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
        return PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun stopPendingIntent(): PendingIntent {
        val intent =
            Intent(this, MediaPlaybackService::class.java).apply {
                action = ACTION_STOP
            }
        return PendingIntent.getService(
            this,
            1,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    companion object {
        const val STATE_PLAYING = "playing"
        const val STATE_PAUSED = "paused"
        const val STATE_BUFFERING = "buffering"
        const val STATE_STOPPED = "stopped"

        const val CMD_PLAY = "play"
        const val CMD_PAUSE = "pause"
        const val CMD_STOP = "stop"
        const val CMD_SEEK = "seek"

        private const val CHANNEL_ID = "koiro_media_playback"
        private const val NOTIFICATION_ID = 2001
        private const val ACTION_SYNC = "com.elecmonkey.koiro.action.MEDIA_SYNC"
        private const val ACTION_STOP = "com.elecmonkey.koiro.action.MEDIA_STOP"
        private const val MAX_ARTWORK_PX = 512

        @Volatile
        var commandListener: ((action: String, positionMs: Long) -> Unit)? = null

        @Volatile
        var imageCache: ImageCache? = null

        @Volatile
        private var instance: MediaPlaybackService? = null

        @Volatile
        private var latestSnapshot: MediaSessionSnapshot? = null

        fun sync(
            context: Context,
            snapshot: MediaSessionSnapshot,
        ) {
            if (snapshot.state == STATE_STOPPED || snapshot.title.isEmpty()) {
                stop(context)
                return
            }
            latestSnapshot = snapshot
            val active = instance
            if (active != null) {
                active.mainHandler.post {
                    latestSnapshot?.let { current ->
                        active.applySnapshot(current, requireForeground = false)
                    }
                }
            } else {
                val intent =
                    Intent(context, MediaPlaybackService::class.java).apply {
                        action = ACTION_SYNC
                    }
                context.startForegroundService(intent)
            }
        }

        fun stop(context: Context) {
            latestSnapshot = null
            val active = instance
            if (active != null) {
                active.mainHandler.post { active.stopAndRemove() }
            } else {
                context.stopService(Intent(context, MediaPlaybackService::class.java))
            }
        }
    }
}
