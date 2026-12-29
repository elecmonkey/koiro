import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Box, ButtonBase, Fade, Tooltip, Typography } from '@mui/material';
import { MyLocationRounded } from '@mui/icons-material';
import type { Language, LyricLine } from '@koiro/shared';
import { LyricSpans, resolveLyricsFont } from './lyrics-display';

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins)}:${secs.toString().padStart(2, '0')}`;
}

export interface LyricsScrollerProps {
  lines: readonly LyricLine[];
  /** 当前高亮行索引；无时间轴或尚未到第一句时为 -1 */
  currentIndex: number;
  /** 歌词是否带有有效时间轴 */
  hasTimestamps: boolean;
  /** 歌词正在异步加载中 */
  isLoading?: boolean;
  /** 歌词语言列表，用于判断字体优先级 */
  languages?: readonly Language[];
  /** 对齐方式：移动端居中更沉浸，PC 端左对齐更易扫读 */
  align?: 'center' | 'left';
  /** comfortable 适合 PC 悬浮展开面板，spacious 适合移动端全屏歌词态 */
  density?: 'comfortable' | 'spacious';
  /** 点击有时间戳的行跳转播放（秒） */
  onSeekLine?: (timeSeconds: number) => void;
  /** 移动端阻止触控冒泡给外层 SwipeableDrawer，防止翻歌词误关面板 */
  stopTouchPropagation?: boolean;
}

const USER_SCROLL_RESUME_MS = 3500;
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 850;

/**
 * 可自由上下翻阅的完整歌词列表：
 * - 自动平滑滚动到视口黄金阅读位（约 38% 高度）
 * - 用户手滑/滚轮/键盘滚动时暂停自动跟随，停止 3.5s 后恢复，或点「回到当前」立刻归位
 * - 有时间轴时点击任意有词行直接 seek 跳转播放
 */
export const LyricsScroller = memo(function LyricsScroller({
  lines,
  currentIndex,
  hasTimestamps,
  isLoading = false,
  languages,
  align = 'center',
  density = 'spacious',
  onSeekLine,
  stopTouchPropagation = false,
}: LyricsScrollerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLElement | null)[]>([]);
  const prevLinesRef = useRef<readonly LyricLine[]>(lines);
  const initializedRef = useRef(false);

  const programmaticRef = useRef(false);
  const programmaticCleanupRef = useRef<(() => void) | null>(null);
  const resumeTimerRef = useRef<number | null>(null);

  const [userScrolling, setUserScrolling] = useState(false);

  const fontFamily = resolveLyricsFont(languages);
  const isSpacious = density === 'spacious';

  const clearProgrammaticLock = useCallback(() => {
    programmaticCleanupRef.current?.();
    programmaticCleanupRef.current = null;
    programmaticRef.current = false;
  }, []);

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior) => {
      const container = containerRef.current;
      const targetEl = lineRefs.current[index];
      if (!container || !targetEl) return;

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const resolvedBehavior: ScrollBehavior = reducedMotion
        ? 'instant'
        : behavior;

      const anchorRatio = 0.38;
      const targetTop = Math.max(
        0,
        targetEl.offsetTop +
          targetEl.offsetHeight / 2 -
          container.clientHeight * anchorRatio,
      );

      // 已经在目标位置附近则不必发滚动，避免无意义的 scrollend 等待
      if (Math.abs(container.scrollTop - targetTop) < 1) {
        clearProgrammaticLock();
        return;
      }

      clearProgrammaticLock();
      programmaticRef.current = true;

      const finish = () => {
        clearProgrammaticLock();
      };

      const timeoutId = window.setTimeout(
        finish,
        resolvedBehavior === 'smooth' ? PROGRAMMATIC_SCROLL_FALLBACK_MS : 60,
      );
      container.addEventListener('scrollend', finish, { once: true });
      programmaticCleanupRef.current = () => {
        window.clearTimeout(timeoutId);
        container.removeEventListener('scrollend', finish);
      };

      container.scrollTo({ top: targetTop, behavior: resolvedBehavior });
    },
    [clearProgrammaticLock],
  );

  // 卸载时清理定时器与监听
  useEffect(
    () => () => {
      clearProgrammaticLock();
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    },
    [clearProgrammaticLock],
  );

  // 首次挂载、切歌、退出手动滚动或当前句变化时自动对齐
  useLayoutEffect(() => {
    lineRefs.current.length = lines.length;
    if (lines.length === 0) {
      prevLinesRef.current = lines;
      initializedRef.current = false;
      return;
    }

    const linesChanged = prevLinesRef.current !== lines;
    prevLinesRef.current = lines;

    if (linesChanged) {
      setUserScrolling(false);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    }

    if (!hasTimestamps) {
      if (linesChanged && containerRef.current) {
        clearProgrammaticLock();
        containerRef.current.scrollTo({ top: 0, behavior: 'instant' });
      }
      initializedRef.current = true;
      return;
    }

    if (userScrolling && !linesChanged) return;

    const targetIndex = currentIndex >= 0 ? currentIndex : 0;
    const behavior: ScrollBehavior =
      !initializedRef.current || linesChanged ? 'instant' : 'smooth';
    initializedRef.current = true;
    scrollToIndex(targetIndex, behavior);
  }, [
    lines,
    currentIndex,
    hasTimestamps,
    userScrolling,
    scrollToIndex,
    clearProgrammaticLock,
  ]);

  const scheduleAutoResume = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      resumeTimerRef.current = null;
      setUserScrolling(false);
    }, USER_SCROLL_RESUME_MS);
  }, []);

  const markUserScroll = useCallback(() => {
    if (!hasTimestamps) return;
    setUserScrolling(true);
    scheduleAutoResume();
  }, [hasTimestamps, scheduleAutoResume]);

  const handleScroll = useCallback(() => {
    if (programmaticRef.current || !hasTimestamps) return;
    markUserScroll();
  }, [hasTimestamps, markUserScroll]);

  const handleRecenter = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    setUserScrolling(false);
  }, []);

  const handleLineClick = useCallback(
    (line: LyricLine) => {
      if (!hasTimestamps || !onSeekLine || line.spans.length === 0) return;
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      setUserScrolling(false);
      onSeekLine(line.startMs / 1000);
    },
    [hasTimestamps, onSeekLine],
  );

  if (lines.length === 0) {
    return (
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 3,
        }}
      >
        <Typography
          variant="body2"
          sx={{ color: 'text.secondary', opacity: 0.6 }}
        >
          {isLoading ? '歌词加载中…' : '暂无歌词'}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        ref={containerRef}
        onWheel={markUserScroll}
        onTouchStart={(e) => {
          if (stopTouchPropagation) e.stopPropagation();
        }}
        onTouchMove={(e) => {
          if (stopTouchPropagation) e.stopPropagation();
        }}
        onScroll={handleScroll}
        sx={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflowX: 'hidden',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y',
          px: isSpacious ? 2.5 : 1.5,
          pt: hasTimestamps ? (isSpacious ? '26vh' : '104px') : 2,
          pb: hasTimestamps ? (isSpacious ? '42vh' : '168px') : 4,
          maskImage:
            'linear-gradient(to bottom, transparent 0%, #000 10%, #000 88%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, #000 10%, #000 88%, transparent 100%)',
          scrollbarWidth: isSpacious ? 'none' : 'thin',
          '&::-webkit-scrollbar': isSpacious
            ? { display: 'none' }
            : { width: 5 },
          '&::-webkit-scrollbar-thumb': {
            borderRadius: 999,
            bgcolor: 'rgba(31, 26, 22, 0.16)',
          },
        }}
      >
        {!hasTimestamps && (
          <Typography
            variant="caption"
            sx={{
              display: 'block',
              textAlign: align,
              color: 'text.secondary',
              opacity: 0.65,
              mb: 1.5,
              px: 1,
            }}
          >
            纯文本歌词（无时间轴同步）
          </Typography>
        )}

        {lines.map((line, index) => {
          const isActive = hasTimestamps && index === currentIndex;
          const isEmpty = line.spans.length === 0;
          const canSeek = hasTimestamps && Boolean(onSeekLine) && !isEmpty;
          const inactiveOpacity = !hasTimestamps
            ? 0.88
            : userScrolling
              ? 0.64
              : 0.4;
          const activeScale = align === 'left' ? 1.02 : 1.04;

          const lineTextSx = {
            fontFamily,
            fontSize: isSpacious ? '1.15rem' : '0.94rem',
            fontWeight: 500,
            lineHeight: isSpacious ? 1.8 : 1.7,
            textAlign: align,
            color: isActive ? 'text.primary' : 'text.secondary',
            opacity: isActive ? 1 : inactiveOpacity,
            transform: isActive ? `scale(${String(activeScale)})` : 'scale(1)',
            transformOrigin: align === 'left' ? 'left center' : 'center center',
            transition:
              'opacity 320ms ease, color 320ms ease, transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
            '@media (prefers-reduced-motion: reduce)': {
              transition: 'none',
            },
            '& ruby': {
              rubyAlign: 'center',
            },
            '& rt': {
              color: isActive ? 'primary.main' : 'inherit',
              transition: 'color 320ms ease',
            },
          } as const;

          if (!canSeek) {
            return (
              <Box
                key={index}
                ref={(el: HTMLDivElement | null) => {
                  lineRefs.current[index] = el;
                }}
                sx={{
                  py: isEmpty ? (isSpacious ? 1 : 0.6) : isSpacious ? 1 : 0.75,
                  px: 1,
                  ...lineTextSx,
                }}
              >
                <LyricSpans spans={line.spans} />
              </Box>
            );
          }

          return (
            <ButtonBase
              key={index}
              ref={(el: HTMLButtonElement | null) => {
                lineRefs.current[index] = el;
              }}
              onClick={() => handleLineClick(line)}
              aria-current={isActive ? 'true' : undefined}
              sx={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: align === 'left' ? 'flex-start' : 'center',
                gap: align === 'left' ? 2 : 1.25,
                py: isSpacious ? 1 : 0.75,
                px: 1.25,
                borderRadius: 1.5,
                textAlign: align,
                transition: 'background-color 180ms ease',
                '@media (hover: hover) and (pointer: fine)': {
                  '&:hover': {
                    bgcolor: 'rgba(45, 107, 95, 0.06)',
                  },
                  '&:hover .koiro-lyric-time': {
                    opacity: 0.75,
                  },
                },
              }}
            >
              <Box
                sx={{
                  flex: align === 'left' ? 1 : undefined,
                  minWidth: 0,
                  pr: align === 'left' ? 1 : 0,
                  ...lineTextSx,
                }}
              >
                <LyricSpans spans={line.spans} />
              </Box>
              {!isSpacious && (
                <Typography
                  className="koiro-lyric-time"
                  variant="caption"
                  sx={{
                    flexShrink: 0,
                    fontVariantNumeric: 'tabular-nums',
                    color: 'primary.main',
                    opacity: 0,
                    transition: 'opacity 180ms ease',
                  }}
                >
                  {formatMs(line.startMs)}
                </Typography>
              )}
            </ButtonBase>
          );
        })}
      </Box>

      {/* 手动翻阅歌词时浮现「回到当前」圆形定位按钮 */}
      <Fade in={hasTimestamps && userScrolling} unmountOnExit>
        <Box
          sx={{
            position: 'absolute',
            right: isSpacious ? 16 : 12,
            bottom: isSpacious ? 14 : 10,
            zIndex: 2,
          }}
        >
          <Tooltip title="回到当前" placement="left">
            <ButtonBase
              onClick={handleRecenter}
              aria-label="回到当前"
              sx={{
                width: isSpacious ? 36 : 32,
                height: isSpacious ? 36 : 32,
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'rgba(253, 250, 246, 0.88)',
                backdropFilter: 'blur(14px)',
                border: '1px solid rgba(31, 26, 22, 0.1)',
                boxShadow: '0 2px 10px rgba(31, 26, 22, 0.07)',
                color: 'primary.main',
                transition:
                  'background-color 160ms ease, border-color 160ms ease, transform 140ms ease',
                '&:active': {
                  transform: 'scale(0.94)',
                },
                '@media (hover: hover) and (pointer: fine)': {
                  '&:hover': {
                    bgcolor: 'rgba(253, 250, 246, 0.98)',
                    borderColor: 'rgba(45, 107, 95, 0.28)',
                  },
                },
              }}
            >
              <MyLocationRounded sx={{ fontSize: isSpacious ? 17 : 15 }} />
            </ButtonBase>
          </Tooltip>
        </Box>
      </Fade>
    </Box>
  );
});
