import { useCallback, useEffect, useRef, useState } from 'react';
import type { LyricLine } from '@koiro/shared';
import {
  Box,
  Divider,
  IconButton,
  Paper,
  Slider,
  Stack,
  Typography,
} from '@mui/material';
import {
  Close,
  CloseFullscreenRounded,
  ExpandLess,
  ExpandMore,
  MusicNote,
  OpenInFullRounded,
  OpenInNew,
  Pause,
  PlayArrow,
} from '@mui/icons-material';
import { Link } from 'react-router';
import { usePlayer } from '@/stores/player';
import { useIsDesktop } from '@/utils/use-is-desktop';
import { LyricsDisplay } from './lyrics-display';
import { LyricsScroller } from './lyrics-scroller';
import { MobilePlayer } from './mobile-player';
import { useLyricsSync } from './use-lyrics-sync';

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins)}:${secs.toString().padStart(2, '0')}`;
}

/** 没有歌词时的稳定空数组，避免每次渲染重新计算 */
const NO_LINES: LyricLine[] = [];

export function FloatingPlayer() {
  const isDesktop = useIsDesktop();
  const {
    track,
    lyrics,
    isPlaying,
    currentTime,
    duration,
    isLoading,
    isMinimized,
    pause,
    resume,
    stop,
    seek,
    toggleMinimize,
  } = usePlayer();
  const [lyricsExpanded, setLyricsExpanded] = useState(false);

  const lines = lyrics?.lines ?? NO_LINES;
  const lyricsLoading = track !== null && track.lyricsId !== null && !lyrics;
  const hasLyrics = lines.length > 0;
  const showExpandedLyrics =
    !isMinimized && lyricsExpanded && (hasLyrics || lyricsLoading);

  // 停止播放或切到明确无歌词的曲目时重置展开状态
  useEffect(() => {
    if (!track || track.lyricsId === null) {
      setLyricsExpanded(false);
    }
  }, [track]);

  const playbackRef = useRef({ isPlaying, isLoading, duration });
  playbackRef.current = { isPlaying, isLoading, duration };

  const handleExpandLyrics = useCallback(() => {
    setLyricsExpanded(true);
  }, []);

  const handleSeekLine = useCallback(
    (timeSeconds: number) => {
      const {
        isPlaying: playing,
        isLoading: loading,
        duration: totalDuration,
      } = playbackRef.current;
      if (loading || totalDuration <= 0) return;
      const target = Math.min(totalDuration, timeSeconds + 0.005);
      seek(target);
      if (!playing) {
        resume();
      }
    },
    [seek, resume],
  );

  // 歌词同步
  const { currentIndex, hasTimestamps } = useLyricsSync(lines, currentTime);

  // PC 端展开歌词时支持 Esc 一键收起回紧凑态（不与弹窗/菜单/输入框冲突）
  useEffect(() => {
    if (!isDesktop || !showExpandedLyrics) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }
      if (
        document.querySelector(
          '[role="dialog"], [role="menu"], .MuiModal-root:not(.MuiModal-hidden)',
        )
      ) {
        return;
      }
      setLyricsExpanded(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDesktop, showExpandedLyrics]);

  // 没有曲目时不显示
  if (!track) return null;

  // 移动端使用停靠式 Mini Player + Bottom Sheet 播放面板
  if (!isDesktop) {
    return <MobilePlayer track={track} />;
  }

  const handleMinimize = () => {
    setLyricsExpanded(false);
    toggleMinimize();
  };

  const handleStop = () => {
    setLyricsExpanded(false);
    stop();
  };

  return (
    <Paper
      elevation={8}
      sx={{
        position: 'fixed',
        bottom: 16,
        right: 16,
        zIndex: 1300,
        borderRadius: 2,
        overflow: 'hidden',
        width: isMinimized ? 'auto' : showExpandedLyrics ? 400 : 340,
        maxWidth: 'calc(100vw - 32px)',
        transition: 'width 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        '@media (prefers-reduced-motion: reduce)': {
          transition: 'none',
        },
      }}
    >
      {/* 收起状态：播放按钮 + 展开按钮 */}
      {isMinimized ? (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{
            alignItems: 'center',
            p: 1,
          }}
        >
          <IconButton
            onClick={isPlaying ? pause : resume}
            color="primary"
            sx={{
              bgcolor: 'primary.light',
              color: 'white',
              '&:hover': { bgcolor: 'primary.main' },
            }}
          >
            {isPlaying ? <Pause /> : <PlayArrow />}
          </IconButton>
          <IconButton size="small" onClick={handleMinimize} title="展开">
            <ExpandLess fontSize="small" />
          </IconButton>
        </Stack>
      ) : (
        <Stack>
          {/* 头部：封面、标题、控制按钮 */}
          <Stack
            direction="row"
            spacing={1.5}
            sx={{
              alignItems: 'center',
              p: 1.5,
              pb: 1,
            }}
          >
            {/* 封面 */}
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: 1,
                bgcolor: 'grey.200',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              {track.coverUrl ? (
                <Box
                  component="img"
                  src={track.coverUrl}
                  alt={track.title}
                  sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <MusicNote sx={{ color: 'grey.400' }} />
              )}
            </Box>

            {/* 标题和艺术家 */}
            <Stack sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                variant="body2"
                noWrap
                sx={{
                  fontWeight: 600,
                  lineHeight: 1.3,
                }}
              >
                {track.title}
              </Typography>
              {track.artist && (
                <Typography
                  variant="caption"
                  noWrap
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {track.artist}
                </Typography>
              )}
            </Stack>

            {/* 控制按钮 */}
            <Stack direction="row" spacing={0.25}>
              {hasLyrics && (
                <IconButton
                  size="small"
                  onClick={() => setLyricsExpanded((prev) => !prev)}
                  title={showExpandedLyrics ? '收起歌词 (Esc)' : '展开歌词'}
                  aria-label={showExpandedLyrics ? '收起歌词' : '展开歌词'}
                >
                  {showExpandedLyrics ? (
                    <CloseFullscreenRounded fontSize="small" />
                  ) : (
                    <OpenInFullRounded fontSize="small" />
                  )}
                </IconButton>
              )}
              <IconButton
                size="small"
                component={Link}
                to={`/songs/${track.songId}`}
                title="查看详情"
              >
                <OpenInNew fontSize="small" />
              </IconButton>
              <IconButton size="small" onClick={handleMinimize} title="收起">
                <ExpandMore fontSize="small" />
              </IconButton>
              <IconButton size="small" onClick={handleStop} title="关闭">
                <Close fontSize="small" />
              </IconButton>
            </Stack>
          </Stack>

          {/* 歌词显示区域：紧凑平滑滚动 ↔ 原位展开可翻阅列表 */}
          <Divider />
          {showExpandedLyrics ? (
            <Box
              sx={{
                height: 'min(420px, 52vh)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <LyricsScroller
                lines={lines}
                currentIndex={currentIndex}
                hasTimestamps={hasTimestamps}
                isLoading={lyricsLoading}
                languages={lyrics?.languages}
                align="left"
                density="comfortable"
                onSeekLine={handleSeekLine}
              />
            </Box>
          ) : (
            <LyricsDisplay
              lines={lines}
              currentIndex={currentIndex}
              hasTimestamps={hasTimestamps}
              isLoading={lyricsLoading}
              languages={lyrics?.languages}
              onExpand={hasLyrics ? handleExpandLyrics : undefined}
            />
          )}
          <Divider />

          {/* 进度条和时间 */}
          <Box sx={{ px: 1.5, pb: 0.5 }}>
            <Slider
              value={currentTime}
              max={duration || 100}
              onChange={(_, value) => seek(value)}
              size="small"
              disabled={isLoading || duration === 0}
              sx={{
                py: 0.5,
                '& .MuiSlider-thumb': {
                  width: 12,
                  height: 12,
                  transition: '0.2s',
                  '&:hover, &.Mui-focusVisible': {
                    boxShadow: '0 0 0 6px rgba(45, 107, 95, 0.16)',
                  },
                },
                '& .MuiSlider-rail': {
                  opacity: 0.3,
                },
              }}
            />
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {formatTime(currentTime)}
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {formatTime(duration)}
              </Typography>
            </Stack>
          </Box>

          {/* 播放控制 */}
          <Stack
            direction="row"
            spacing={1}
            sx={{
              justifyContent: 'center',
              alignItems: 'center',
              pb: 1.5,
            }}
          >
            <IconButton
              onClick={isPlaying ? pause : resume}
              disabled={isLoading}
              color="primary"
              sx={{
                bgcolor: 'primary.main',
                color: 'white',
                width: 44,
                height: 44,
                '&:hover': { bgcolor: 'primary.dark' },
                '&.Mui-disabled': { bgcolor: 'grey.300', color: 'grey.500' },
              }}
            >
              {isLoading ? (
                <Box
                  sx={{
                    width: 20,
                    height: 20,
                    border: '2px solid',
                    borderColor: 'inherit',
                    borderTopColor: 'transparent',
                    borderRadius: '50%',
                    animation: 'koiroSpin 1s linear infinite',
                  }}
                />
              ) : isPlaying ? (
                <Pause />
              ) : (
                <PlayArrow />
              )}
            </IconButton>
          </Stack>
        </Stack>
      )}
    </Paper>
  );
}
