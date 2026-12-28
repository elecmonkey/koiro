import { useCallback, useEffect, useRef, useState } from 'react';
import type { LyricLine } from '@koiro/shared';
import {
  Box,
  ButtonBase,
  IconButton,
  Slider,
  Stack,
  SwipeableDrawer,
  Typography,
} from '@mui/material';
import {
  Close,
  CloseFullscreenRounded,
  KeyboardArrowDownRounded,
  MusicNote,
  OpenInNewRounded,
  Pause,
  PlayArrow,
} from '@mui/icons-material';
import { Link, useLocation } from 'react-router';
import {
  BOTTOM_NAV_HEIGHT,
  MINI_PLAYER_HEIGHT,
  isBottomNavVisible,
} from '@/components/layout/mobile-routes';
import { usePlayer, type Track } from '@/stores/player';
import { useBackToClose } from '@/utils/use-back-to-close';
import { LyricsDisplay } from './lyrics-display';
import { LyricsScroller } from './lyrics-scroller';
import { useLyricsSync } from './use-lyrics-sync';

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins)}:${secs.toString().padStart(2, '0')}`;
}

function linePlainText(line: LyricLine | null): string {
  if (!line) return '';
  return line.spans
    .map((span) => (span.type === 'text' ? span.text : span.base))
    .join('')
    .trim();
}

const NO_LINES: LyricLine[] = [];

function LoadingSpinner({ size = 18 }: { size?: number }) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        border: '2px solid',
        borderColor: 'inherit',
        borderTopColor: 'transparent',
        borderRadius: '50%',
        animation: 'koiroSpin 1s linear infinite',
      }}
    />
  );
}

/** 移动端播放器：停靠在底部导航上方的全宽 Mini Player + 点击展开的 Bottom Sheet 播放面板 */
export function MobilePlayer({ track }: { track: Track }) {
  const { pathname } = useLocation();
  const {
    lyrics,
    isPlaying,
    currentTime,
    duration,
    isLoading,
    pause,
    resume,
    stop,
    seek,
  } = usePlayer();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [lyricsExpanded, setLyricsExpanded] = useState(false);

  const lines = lyrics?.lines ?? NO_LINES;
  const lyricsLoading = track.lyricsId !== null && lyrics === null;
  const hasLyrics = lines.length > 0;
  const showFullLyrics = lyricsExpanded && (hasLyrics || lyricsLoading);

  // 切到明确无歌词的曲目时重置展开状态
  useEffect(() => {
    if (track.lyricsId === null) {
      setLyricsExpanded(false);
    }
  }, [track.versionId, track.lyricsId]);

  const showFullLyricsRef = useRef(showFullLyrics);
  showFullLyricsRef.current = showFullLyrics;

  const playbackRef = useRef({ isPlaying, isLoading, duration });
  playbackRef.current = { isPlaying, isLoading, duration };

  const handleCloseSheet = useCallback(() => {
    setSheetOpen(false);
    setLyricsExpanded(false);
  }, []);

  const handleExpandLyrics = useCallback(() => {
    setLyricsExpanded(true);
  }, []);

  useBackToClose(sheetOpen, () => {
    if (showFullLyricsRef.current) {
      showFullLyricsRef.current = false;
      setLyricsExpanded(false);
      return false;
    }
    handleCloseSheet();
  });

  const { currentIndex, currentLine, hasTimestamps, isPreview } = useLyricsSync(
    lines,
    currentTime,
  );

  const showBottomNav = isBottomNavVisible(pathname);
  const progress =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;
  const activeLyricText =
    hasTimestamps && !isPreview ? linePlainText(currentLine) : '';
  const subtitle = activeLyricText || track.artist || track.extraVersionLabel;

  const handleTogglePlay = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (isPlaying) pause();
    else resume();
  };

  const handleStop = (event: React.MouseEvent) => {
    event.stopPropagation();
    handleCloseSheet();
    stop();
  };

  const handleSeekLine = useCallback(
    (timeSeconds: number) => {
      const {
        isPlaying: playing,
        isLoading: loading,
        duration: totalDuration,
      } = playbackRef.current;
      if (loading || totalDuration <= 0) return;
      // 略加 5ms 余量避免浮点/解码器精度误差导致短暂回跳上一句
      const target = Math.min(totalDuration, timeSeconds + 0.005);
      seek(target);
      if (!playing) {
        resume();
      }
    },
    [seek, resume],
  );

  return (
    <>
      {/* 停靠式 Mini Player Bar */}
      <Box
        sx={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: showBottomNav
            ? `calc(${String(BOTTOM_NAV_HEIGHT)}px + env(safe-area-inset-bottom))`
            : 'env(safe-area-inset-bottom)',
          zIndex: 1190,
          height: MINI_PLAYER_HEIGHT,
          bgcolor: 'rgba(253, 250, 246, 0.96)',
          backdropFilter: 'blur(14px)',
          borderTop: '1px solid rgba(31, 26, 22, 0.08)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 顶边 2px 细进度条 */}
        <Box
          sx={{
            height: 2,
            width: '100%',
            bgcolor: 'rgba(31, 26, 22, 0.08)',
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              height: '100%',
              width: `${String(progress)}%`,
              bgcolor: 'primary.main',
              transition: 'width 200ms linear',
            }}
          />
        </Box>

        <Box
          sx={{
            position: 'relative',
            flex: 1,
            minWidth: 0,
          }}
        >
          <ButtonBase
            onClick={() => setSheetOpen(true)}
            aria-label={`展开播放器：${track.title}`}
            sx={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-start',
              gap: 1.25,
              pl: 1.5,
              pr: 11,
              textAlign: 'left',
            }}
          >
            {/* 小封面 */}
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 1,
                bgcolor: 'grey.200',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
                border: '1px solid rgba(31, 26, 22, 0.06)',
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
                <MusicNote sx={{ color: 'grey.400', fontSize: 20 }} />
              )}
            </Box>

            {/* 标题与歌词/歌手 */}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                variant="body2"
                noWrap
                sx={{ fontWeight: 600, lineHeight: 1.3 }}
              >
                {track.title}
              </Typography>
              {subtitle && (
                <Typography
                  variant="caption"
                  noWrap
                  sx={{ color: 'text.secondary', display: 'block' }}
                >
                  {subtitle}
                </Typography>
              )}
            </Box>
          </ButtonBase>

          {/* 播放与关闭按钮 - 放在 ButtonBase 外部避免 button 嵌套 */}
          <Stack
            direction="row"
            spacing={0.25}
            sx={{
              position: 'absolute',
              right: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              alignItems: 'center',
            }}
          >
            <IconButton
              size="small"
              onClick={handleTogglePlay}
              disabled={isLoading}
              aria-label={isPlaying ? '暂停' : '播放'}
              sx={{
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                width: 34,
                height: 34,
                '&:hover': { bgcolor: 'primary.dark' },
                '&.Mui-disabled': { bgcolor: 'grey.300', color: 'grey.500' },
              }}
            >
              {isLoading ? (
                <LoadingSpinner size={16} />
              ) : isPlaying ? (
                <Pause fontSize="small" />
              ) : (
                <PlayArrow fontSize="small" />
              )}
            </IconButton>
            <IconButton
              size="small"
              onClick={handleStop}
              aria-label="关闭播放器"
              sx={{ color: 'text.secondary' }}
            >
              <Close fontSize="small" />
            </IconButton>
          </Stack>
        </Box>
      </Box>

      {/* 展开态可下拉关闭的 Bottom Sheet 播放面板 */}
      <SwipeableDrawer
        anchor="bottom"
        open={sheetOpen}
        onOpen={() => setSheetOpen(true)}
        onClose={handleCloseSheet}
        disableSwipeToOpen
        disableDiscovery
        swipeAreaWidth={0}
        slotProps={{
          paper: {
            sx: {
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              bgcolor: 'background.paper',
              backgroundImage:
                'radial-gradient(circle at top center, rgba(45,107,95,0.08), transparent 55%)',
              height: showFullLyrics ? '92dvh' : 'auto',
              maxHeight: '92dvh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              pb: 'calc(20px + env(safe-area-inset-bottom))',
            },
          },
        }}
      >
        {showFullLyrics ? (
          <Stack
            sx={{
              flex: 1,
              minHeight: 0,
              pt: 1.25,
            }}
          >
            {/* 顶部下拉把手 */}
            <Box
              onClick={handleCloseSheet}
              sx={{
                width: 36,
                height: 4,
                borderRadius: 999,
                bgcolor: 'rgba(31, 26, 22, 0.18)',
                alignSelf: 'center',
                cursor: 'grab',
                mb: 1.25,
                flexShrink: 0,
              }}
            />

            {/* 歌词态顶栏：小封面 + 歌名歌手（点击返回封面态） / 收起歌词与关闭 */}
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                px: 2,
                pb: 1,
                flexShrink: 0,
              }}
            >
              <ButtonBase
                onClick={() => setLyricsExpanded(false)}
                aria-label="返回播放封面"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  gap: 1.25,
                  py: 0.5,
                  px: 0.5,
                  borderRadius: 1.5,
                  textAlign: 'left',
                }}
              >
                <Box
                  sx={{
                    width: 36,
                    height: 36,
                    borderRadius: 1,
                    bgcolor: 'grey.200',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    flexShrink: 0,
                    border: '1px solid rgba(31, 26, 22, 0.06)',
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
                    <MusicNote sx={{ color: 'grey.400', fontSize: 18 }} />
                  )}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    noWrap
                    sx={{ fontWeight: 600, lineHeight: 1.3 }}
                  >
                    {track.title}
                  </Typography>
                  {track.artist && (
                    <Typography
                      variant="caption"
                      noWrap
                      sx={{ color: 'text.secondary', display: 'block' }}
                    >
                      {track.artist}
                    </Typography>
                  )}
                </Box>
              </ButtonBase>

              <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }}>
                <IconButton
                  size="small"
                  onClick={() => setLyricsExpanded(false)}
                  aria-label="收起歌词"
                >
                  <CloseFullscreenRounded fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  onClick={handleCloseSheet}
                  aria-label="收起播放器"
                >
                  <KeyboardArrowDownRounded />
                </IconButton>
              </Stack>
            </Stack>

            {/* 全高可上下翻阅歌词列表 */}
            <LyricsScroller
              lines={lines}
              currentIndex={currentIndex}
              hasTimestamps={hasTimestamps}
              isLoading={lyricsLoading}
              languages={lyrics?.languages}
              align="center"
              density="spacious"
              onSeekLine={handleSeekLine}
              stopTouchPropagation
            />

            {/* 底部紧凑播放控制 */}
            <Stack spacing={1} sx={{ px: 2.5, pt: 1, flexShrink: 0 }}>
              <Box sx={{ px: 0.5 }}>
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
                    },
                    '& .MuiSlider-rail': {
                      opacity: 0.25,
                    },
                  }}
                />
                <Stack
                  direction="row"
                  sx={{ justifyContent: 'space-between', mt: -0.5 }}
                >
                  <Typography
                    variant="caption"
                    sx={{ color: 'text.secondary' }}
                  >
                    {formatTime(currentTime)}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: 'text.secondary' }}
                  >
                    {formatTime(duration)}
                  </Typography>
                </Stack>
              </Box>

              <Stack
                direction="row"
                sx={{ justifyContent: 'center', alignItems: 'center' }}
              >
                <IconButton
                  onClick={isPlaying ? pause : resume}
                  disabled={isLoading}
                  aria-label={isPlaying ? '暂停' : '播放'}
                  sx={{
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    width: 46,
                    height: 46,
                    boxShadow: '0 6px 16px rgba(45, 107, 95, 0.28)',
                    '&:hover': { bgcolor: 'primary.dark' },
                    '&.Mui-disabled': {
                      bgcolor: 'grey.300',
                      color: 'grey.500',
                    },
                  }}
                >
                  {isLoading ? (
                    <LoadingSpinner size={18} />
                  ) : isPlaying ? (
                    <Pause />
                  ) : (
                    <PlayArrow />
                  )}
                </IconButton>
              </Stack>
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={2} sx={{ px: 2.5, pt: 1.25 }}>
            {/* 顶部下拉把手（支持向下滑动或点击收起） */}
            <Box
              onClick={handleCloseSheet}
              sx={{
                width: 36,
                height: 4,
                borderRadius: 999,
                bgcolor: 'rgba(31, 26, 22, 0.18)',
                alignSelf: 'center',
                cursor: 'grab',
              }}
            />

            {/* 面板顶栏：收起 / 居中标题（非主版本时附轻巧标签） / 查看详情与关闭 */}
            <Box
              sx={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <IconButton
                size="small"
                onClick={handleCloseSheet}
                aria-label="收起播放器"
              >
                <KeyboardArrowDownRounded />
              </IconButton>
              <Stack
                direction="row"
                spacing={0.75}
                sx={{
                  position: 'absolute',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  alignItems: 'center',
                  pointerEvents: 'none',
                  maxWidth: '55%',
                }}
              >
                <Typography
                  variant="caption"
                  noWrap
                  sx={{ color: 'text.secondary' }}
                >
                  正在播放
                </Typography>
                {track.extraVersionLabel && (
                  <Box
                    component="span"
                    sx={{
                      px: 0.75,
                      py: 0.15,
                      borderRadius: 1,
                      bgcolor: 'rgba(31, 26, 22, 0.06)',
                      color: 'text.secondary',
                      fontSize: 10.5,
                      lineHeight: 1.3,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {track.extraVersionLabel}
                  </Box>
                )}
              </Stack>
              <Stack direction="row" spacing={0.5}>
                <IconButton
                  size="small"
                  component={Link}
                  to={`/songs/${track.songId}`}
                  onClick={handleCloseSheet}
                  aria-label="查看歌曲详情"
                >
                  <OpenInNewRounded fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  onClick={handleStop}
                  aria-label="关闭播放器"
                >
                  <Close fontSize="small" />
                </IconButton>
              </Stack>
            </Box>

            {/* 大封面 */}
            <Box
              sx={{
                width: 'min(220px, 56vw)',
                height: 'min(220px, 56vw)',
                alignSelf: 'center',
                borderRadius: 2.5,
                bgcolor: 'grey.200',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                boxShadow: '0 14px 32px rgba(31, 26, 22, 0.16)',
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
                <MusicNote sx={{ color: 'grey.400', fontSize: 56 }} />
              )}
            </Box>

            {/* 歌名与歌手 */}
            <Stack spacing={0.25} sx={{ textAlign: 'center', px: 1 }}>
              <Typography
                variant="h6"
                noWrap
                sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}
              >
                {track.title}
              </Typography>
              {track.artist && (
                <Typography
                  variant="body2"
                  noWrap
                  sx={{ color: 'text.secondary' }}
                >
                  {track.artist}
                </Typography>
              )}
            </Stack>

            {/* 同步歌词（点击进入全屏歌词态） */}
            <Box
              sx={{
                borderRadius: 2,
                bgcolor: 'rgba(31, 26, 22, 0.03)',
                overflow: 'hidden',
              }}
            >
              <LyricsDisplay
                lines={lines}
                currentIndex={currentIndex}
                hasTimestamps={hasTimestamps}
                isLoading={lyricsLoading}
                languages={lyrics?.languages}
                onExpand={hasLyrics ? handleExpandLyrics : undefined}
              />
            </Box>

            {/* 进度条 */}
            <Box sx={{ px: 0.5 }}>
              <Slider
                value={currentTime}
                max={duration || 100}
                onChange={(_, value) => seek(value)}
                size="small"
                disabled={isLoading || duration === 0}
                sx={{
                  py: 0.5,
                  '& .MuiSlider-thumb': {
                    width: 14,
                    height: 14,
                  },
                  '& .MuiSlider-rail': {
                    opacity: 0.25,
                  },
                }}
              />
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', mt: -0.5 }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {formatTime(currentTime)}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {formatTime(duration)}
                </Typography>
              </Stack>
            </Box>

            {/* 大号居中播放/暂停按钮 */}
            <Stack
              direction="row"
              sx={{ justifyContent: 'center', alignItems: 'center', pt: 0.5 }}
            >
              <IconButton
                onClick={isPlaying ? pause : resume}
                disabled={isLoading}
                aria-label={isPlaying ? '暂停' : '播放'}
                sx={{
                  bgcolor: 'primary.main',
                  color: 'primary.contrastText',
                  width: 56,
                  height: 56,
                  boxShadow: '0 8px 20px rgba(45, 107, 95, 0.32)',
                  '&:hover': { bgcolor: 'primary.dark' },
                  '&.Mui-disabled': { bgcolor: 'grey.300', color: 'grey.500' },
                }}
              >
                {isLoading ? (
                  <LoadingSpinner size={22} />
                ) : isPlaying ? (
                  <Pause fontSize="large" />
                ) : (
                  <PlayArrow fontSize="large" />
                )}
              </IconButton>
            </Stack>
          </Stack>
        )}
      </SwipeableDrawer>
    </>
  );
}
