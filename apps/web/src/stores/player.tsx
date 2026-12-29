import type {
  AudioVersionId,
  Lyrics,
  LyricsId,
  SongId,
  SongSummary,
  StaffCredit,
} from '@koiro/shared';
import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import { Snackbar } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { audioUrl, fetchSong } from '@/api';
import { queryKeys } from '@/query';
import {
  deleteNativeAudioItem,
  hasNativeMediaSession,
  recordNativeTrackMeta,
  subscribeNativeMediaCommand,
  syncNativeMediaSession,
} from '@/utils/native-shell';

/** 正在播放的一个音频版本 */
export interface Track {
  songId: SongId;
  title: string;
  artist: string;
  coverUrl: string;
  /** 同一首歌的不同版本靠它区分 */
  versionId: AudioVersionId;
  versionName: string;
  /** 仅在多版本且非默认版本时用于轻提示（主版本/唯一版本留空隐藏） */
  extraVersionLabel?: string;
  /** 播放这个版本时显示的歌词 */
  lyricsId: LyricsId | null;
}

/** 卡片上显示的演唱者：优先取演唱相关的 staff，没有时列出所有人 */
export function artistOf(staff: readonly StaffCredit[]): string {
  const singers = staff.filter((credit) => /演唱|歌|vocal/i.test(credit.role));
  return (singers.length > 0 ? singers : staff)
    .flatMap((credit) => credit.names)
    .join('、');
}

/** 列表里的歌曲：播放默认版本 */
export function trackOf(song: SongSummary): Track {
  return {
    songId: song.id,
    title: song.title,
    artist: artistOf(song.staff),
    coverUrl: song.coverUrl,
    versionId: song.defaultVersion.id,
    versionName: song.defaultVersion.name,
    lyricsId: song.defaultVersion.lyricsId,
  };
}

interface PlayerState {
  track: Track | null;
  /** 当前版本绑定的歌词；加载中或没有绑定时为空 */
  lyrics: Lyrics | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLoading: boolean;
  error: string | null;
  isMinimized: boolean;
}

interface PlayerContextValue extends PlayerState {
  /** 已经拿到歌词时可以直接传入，否则按 `track.lyricsId` 加载 */
  play: (track: Track, lyrics?: Lyrics | null) => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  seek: (time: number) => void;
  toggleMinimize: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer must be used within PlayerProvider');
  }
  return ctx;
}

export function usePlayerOptional() {
  return useContext(PlayerContext);
}

interface PlayerProviderProps {
  children: ReactNode;
}

export function PlayerProvider({ children }: PlayerProviderProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<Track | null>(null);
  const retriedVersionRef = useRef<AudioVersionId | null>(null);
  const hadNativeSessionRef = useRef(false);

  const client = useQueryClient();

  // 歌词随歌曲详情一起取，与详情页共用缓存；返回时若已切到别的版本则丢弃
  const loadLyrics = useCallback(
    async (track: Track) => {
      const song = await client
        .fetchQuery({
          queryKey: queryKeys.song(track.songId),
          queryFn: ({ signal }) => fetchSong(track.songId, { signal }),
        })
        .catch(() => null);
      const lyrics = song?.lyrics.find((item) => item.id === track.lyricsId);
      if (!lyrics) return;
      setState((prev) =>
        prev.track?.versionId === track.versionId ? { ...prev, lyrics } : prev,
      );
    },
    [client],
  );

  const [state, setState] = useState<PlayerState>({
    track: null,
    lyrics: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    isLoading: false,
    error: null,
    isMinimized: false,
  });

  // 播放新曲目
  const play = useCallback(
    async (track: Track, lyrics?: Lyrics | null) => {
      trackRef.current = track;
      retriedVersionRef.current = null;
      setState((prev) => ({
        ...prev,
        track,
        lyrics: lyrics ?? null,
        isLoading: true,
        error: null,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
        isMinimized: false,
      }));

      if (typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__) {
        recordNativeTrackMeta(track);
      }

      if (lyrics === undefined && track.lyricsId) {
        void loadLyrics(track);
      }

      try {
        const audio = audioRef.current;
        if (audio) {
          // 后端 302 到当天有效的签名 URL
          audio.src = audioUrl(track.versionId);
          audio.load();
          await audio.play();
          setState((prev) => ({ ...prev, isPlaying: true, isLoading: false }));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const offline = typeof navigator !== 'undefined' && !navigator.onLine;
        setState((prev) => ({
          ...prev,
          isLoading: false,
          error: offline
            ? '无网络连接'
            : err instanceof Error
              ? err.message
              : '播放失败',
        }));
      }
    },
    [loadLyrics],
  );

  const pause = useCallback(() => {
    audioRef.current?.pause();
    setState((prev) => ({ ...prev, isPlaying: false }));
  }, []);

  const resume = useCallback(() => {
    audioRef.current
      ?.play()
      .then(() => setState((prev) => ({ ...prev, isPlaying: true })))
      .catch(() => {
        // ignore
      });
  }, []);

  const stop = useCallback(() => {
    trackRef.current = null;
    retriedVersionRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
    }
    setState((prev) => ({
      ...prev,
      track: null,
      lyrics: null,
      isPlaying: false,
      isLoading: false,
      error: null,
      currentTime: 0,
      duration: 0,
    }));
  }, []);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (audio && isFinite(time)) {
      audio.currentTime = time;
      setState((prev) => ({ ...prev, currentTime: time }));
      if (
        typeof __ANDROID_SHELL__ !== 'undefined' &&
        __ANDROID_SHELL__ &&
        hasNativeMediaSession()
      ) {
        const currentTrack = trackRef.current;
        if (currentTrack) {
          const durMs =
            isFinite(audio.duration) && audio.duration > 0
              ? Math.round(audio.duration * 1000)
              : 0;
          syncNativeMediaSession({
            title: currentTrack.title,
            artist: currentTrack.artist,
            album:
              currentTrack.extraVersionLabel || currentTrack.versionName || '',
            coverUrl: currentTrack.coverUrl,
            state: audio.paused ? 'paused' : 'playing',
            positionMs: Math.max(0, Math.round(time * 1000)),
            durationMs: durMs,
          });
        }
      }
    }
  }, []);

  const toggleMinimize = useCallback(() => {
    setState((prev) => ({ ...prev, isMinimized: !prev.isMinimized }));
  }, []);

  // 音频事件处理
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      setState((prev) => ({ ...prev, currentTime: audio.currentTime }));
    };

    const handleDurationChange = () => {
      setState((prev) => ({ ...prev, duration: audio.duration || 0 }));
    };

    const handleEnded = () => {
      setState((prev) => ({ ...prev, isPlaying: false, currentTime: 0 }));
    };

    const handleError = () => {
      const currentTrack = trackRef.current;
      // 关闭播放器清空 src 时不弹伪错误
      if (!audio.getAttribute('src') || !currentTrack) return;

      const offline = typeof navigator !== 'undefined' && !navigator.onLine;

      // Android 壳下若本地音频缓存损坏，自动清理该条缓存并回退网络重试一次
      if (
        typeof __ANDROID_SHELL__ !== 'undefined' &&
        __ANDROID_SHELL__ &&
        !offline &&
        retriedVersionRef.current !== currentTrack.versionId
      ) {
        retriedVersionRef.current = currentTrack.versionId;
        const failedSrc = audio.src;
        const resumeAt = audio.currentTime;
        const wasPaused = audio.paused;
        void (async () => {
          await deleteNativeAudioItem(currentTrack.versionId);
          // 等待期间切了歌或重新点了播放，就不再接管
          if (trackRef.current !== currentTrack || audio.src !== failedSrc) {
            return;
          }
          // 换一个 URL：同一 URL 会复用内核里来自磁盘的旧缓冲，与网络来源混用后再次报错
          const retrySrc = `${audioUrl(currentTrack.versionId)}?retry=${Date.now()}`;
          audio.src = retrySrc;
          audio.addEventListener(
            'loadedmetadata',
            () => {
              if (audio.getAttribute('src') !== retrySrc) return;
              if (resumeAt > 0) audio.currentTime = resumeAt;
              if (wasPaused)
                setState((prev) => ({ ...prev, isLoading: false }));
            },
            { once: true },
          );
          audio.load();
          if (wasPaused) return;
          try {
            await audio.play();
          } catch {
            // ignore
          }
        })();
        return;
      }

      setState((prev) => ({
        ...prev,
        isLoading: false,
        isPlaying: false,
        error: offline ? '无网络连接' : '音频加载失败',
      }));
    };

    const handleCanPlay = () => {
      setState((prev) => ({ ...prev, isLoading: false }));
    };

    const handleWaiting = () => {
      setState((prev) => ({ ...prev, isLoading: true }));
    };

    const handlePlaying = () => {
      setState((prev) => ({ ...prev, isLoading: false, isPlaying: true }));
    };

    const handlePause = () => {
      setState((prev) =>
        prev.isPlaying ? { ...prev, isPlaying: false } : prev,
      );
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('durationchange', handleDurationChange);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('durationchange', handleDurationChange);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
    };
  }, []);

  // Android 原生壳：同步媒体状态到原生 MediaPlaybackService，并接收通知栏/锁屏/线控指令
  useEffect(() => {
    if (
      typeof __ANDROID_SHELL__ === 'undefined' ||
      !__ANDROID_SHELL__ ||
      !hasNativeMediaSession()
    ) {
      return;
    }
    return subscribeNativeMediaCommand((action, positionMs) => {
      switch (action) {
        case 'play':
          resume();
          break;
        case 'pause':
          pause();
          break;
        case 'stop':
          stop();
          break;
        case 'seek':
          seek(positionMs / 1000);
          break;
      }
    });
  }, [pause, resume, seek, stop]);

  useEffect(() => {
    if (
      typeof __ANDROID_SHELL__ === 'undefined' ||
      !__ANDROID_SHELL__ ||
      !hasNativeMediaSession()
    ) {
      return;
    }
    if (!state.track) {
      if (!hadNativeSessionRef.current) return;
      hadNativeSessionRef.current = false;
      syncNativeMediaSession({
        title: '',
        artist: '',
        album: '',
        coverUrl: '',
        state: 'stopped',
        positionMs: 0,
        durationMs: 0,
      });
      return;
    }
    hadNativeSessionRef.current = true;

    const audio = audioRef.current;
    const positionMs = Math.max(
      0,
      Math.round((audio?.currentTime ?? 0) * 1000),
    );
    const durationMs =
      isFinite(state.duration) && state.duration > 0
        ? Math.round(state.duration * 1000)
        : 0;
    syncNativeMediaSession({
      title: state.track.title,
      artist: state.track.artist,
      album: state.track.extraVersionLabel || state.track.versionName || '',
      coverUrl: state.track.coverUrl,
      state: state.isLoading
        ? 'buffering'
        : state.isPlaying
          ? 'playing'
          : 'paused',
      positionMs,
      durationMs,
    });
  }, [state.track, state.isPlaying, state.isLoading, state.duration]);

  // 非 Android 壳环境：接入浏览器标准 Media Session API，提供桌面/移动端浏览器媒体控制与封面展示
  useEffect(() => {
    if (typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const ms = navigator.mediaSession;
    const setHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // 部分浏览器不支持特定 action
      }
    };

    setHandler('play', () => resume());
    setHandler('pause', () => pause());
    setHandler('stop', () => stop());
    setHandler('seekto', (details) => {
      if (details.seekTime !== undefined) {
        seek(details.seekTime);
      }
    });

    return () => {
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('stop', null);
      setHandler('seekto', null);
    };
  }, [pause, resume, seek, stop]);

  useEffect(() => {
    if (typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const ms = navigator.mediaSession;
    if (!state.track) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: state.track.title,
        artist: state.track.artist || 'Koiro',
        album: state.track.extraVersionLabel || state.track.versionName || '',
        artwork: state.track.coverUrl ? [{ src: state.track.coverUrl }] : [],
      });
    }
    ms.playbackState = state.isPlaying ? 'playing' : 'paused';
  }, [state.track, state.isPlaying]);

  useEffect(() => {
    if (typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    if (!state.track || !isFinite(state.duration) || state.duration <= 0) {
      return;
    }

    try {
      navigator.mediaSession.setPositionState?.({
        duration: state.duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(state.currentTime, state.duration)),
      });
    } catch {
      // ignore
    }
  }, [state.track, state.duration, state.isPlaying, state.currentTime]);

  return (
    <PlayerContext.Provider
      value={{
        ...state,
        play,
        pause,
        resume,
        stop,
        seek,
        toggleMinimize,
        audioRef,
      }}
    >
      {/* 隐藏的 audio 元素 */}
      {/* rslint-disable-next-line jsx-a11y/media-has-caption -- 纯音乐播放，歌词在播放器中单独展示 */}
      <audio ref={audioRef} preload="metadata" />
      {children}
      <Snackbar
        open={state.error !== null}
        autoHideDuration={3000}
        message={state.error}
        onClose={() => setState((prev) => ({ ...prev, error: null }))}
      />
    </PlayerContext.Provider>
  );
}
