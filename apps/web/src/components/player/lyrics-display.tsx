import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { OpenInFullRounded } from '@mui/icons-material';
import type { Language, LyricLine, Span } from '@koiro/shared';
import { lyricsFontFamily } from '@/utils/lyrics-font';

export const DEFAULT_LYRICS_FONT =
  'var(--font-body), var(--font-jp-sans), "Noto Sans SC", sans-serif';

export function resolveLyricsFont(languages?: readonly Language[]): string {
  return (languages && lyricsFontFamily(languages)) || DEFAULT_LYRICS_FONT;
}

/** 渲染单行歌词的文本与注音；空行显示为柔和的间奏符号 */
export function LyricSpans({ spans }: { spans: readonly Span[] }) {
  if (spans.length === 0) {
    return (
      <Box
        component="span"
        aria-label="间奏"
        sx={{ letterSpacing: '0.35em', opacity: 0.7 }}
      >
        ···
      </Box>
    );
  }
  return (
    <>
      {spans.map((span, index) => {
        switch (span.type) {
          case 'text':
            return <span key={index}>{span.text}</span>;
          case 'ruby':
            return (
              <ruby key={index} style={{ rubyPosition: 'over' }}>
                {span.base}
                <rp>(</rp>
                <rt style={{ fontSize: '0.68em', fontWeight: 400 }}>
                  {span.ruby}
                </rt>
                <rp>)</rp>
              </ruby>
            );
        }
      })}
    </>
  );
}

export interface LyricsDisplayProps {
  lines: readonly LyricLine[];
  /** 当前高亮行索引；无时间轴或尚未到第一句时为 -1 */
  currentIndex: number;
  /** 歌词是否带有有效时间轴 */
  hasTimestamps: boolean;
  /** 歌词正在异步加载中 */
  isLoading?: boolean;
  /** 歌词语言列表，用于判断字体优先级 */
  languages?: readonly Language[];
  /** 点击紧凑歌词区展开完整歌词列表 */
  onExpand?: () => void;
}

const COMPACT_VIEWPORT_HEIGHT = 110;

/**
 * 紧凑滚动歌词视图：渲染完整歌词列表并通过 translate3d 平滑居中，
 * 行节点不销毁重建，仅过渡 opacity / color / transform，避免闪烁与重排。
 */
export const LyricsDisplay = memo(function LyricsDisplay({
  lines,
  currentIndex,
  hasTimestamps,
  isLoading = false,
  languages,
  onExpand,
}: LyricsDisplayProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const prevLinesRef = useRef<readonly LyricLine[]>(lines);
  const prevResizeTickRef = useRef(0);
  const initializedRef = useRef(false);

  const [scrollState, setScrollState] = useState<{
    offsetY: number;
    animate: boolean;
  }>({ offsetY: 0, animate: false });
  const [resizeTick, setResizeTick] = useState(0);

  // 容器宽度变化时重新测量每行高度并对齐
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setResizeTick((tick) => tick + 1);
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [lines.length]);

  // 预览期或无时间轴时居中第 2 行（索引 1）以展示前三行
  const targetIndex =
    hasTimestamps && currentIndex >= 0
      ? currentIndex
      : lines.length >= 2
        ? 1
        : 0;

  useLayoutEffect(() => {
    lineRefs.current.length = lines.length;
    if (lines.length === 0) {
      prevLinesRef.current = lines;
      initializedRef.current = false;
      return;
    }

    const viewport = viewportRef.current;
    const targetEl = lineRefs.current[targetIndex];
    if (!viewport || !targetEl) return;

    const linesChanged = prevLinesRef.current !== lines;
    const resized = prevResizeTickRef.current !== resizeTick;
    prevLinesRef.current = lines;
    prevResizeTickRef.current = resizeTick;

    const shouldAnimate = initializedRef.current && !linesChanged && !resized;
    initializedRef.current = true;

    const viewportHeight = viewport.clientHeight || COMPACT_VIEWPORT_HEIGHT;
    const targetCenter = targetEl.offsetTop + targetEl.offsetHeight / 2;
    const nextOffsetY = viewportHeight / 2 - targetCenter;

    setScrollState((prev) => {
      if (
        Math.abs(prev.offsetY - nextOffsetY) < 0.5 &&
        prev.animate === shouldAnimate
      ) {
        return prev;
      }
      return {
        offsetY: nextOffsetY,
        animate: shouldAnimate,
      };
    });
  }, [lines, targetIndex, resizeTick]);

  const fontFamily = resolveLyricsFont(languages);

  if (lines.length === 0) {
    return (
      <Box
        sx={{
          height: COMPACT_VIEWPORT_HEIGHT,
          px: 1.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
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

  const content = (
    <Box
      ref={viewportRef}
      sx={{
        position: 'relative',
        width: '100%',
        height: COMPACT_VIEWPORT_HEIGHT,
        overflow: 'hidden',
        maskImage:
          'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
      }}
    >
      <Box
        sx={{
          px: 2.5,
          transform: `translate3d(0, ${String(scrollState.offsetY)}px, 0)`,
          transition: scrollState.animate
            ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'none',
          willChange: 'transform',
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none',
          },
        }}
      >
        {lines.map((line, index) => {
          const isActive = hasTimestamps && index === currentIndex;
          return (
            <Box
              key={index}
              ref={(el: HTMLDivElement | null) => {
                lineRefs.current[index] = el;
              }}
              sx={{
                py: 0.35,
                fontFamily,
                fontSize: '0.88rem',
                fontWeight: 500,
                lineHeight: 1.65,
                textAlign: 'center',
                color: isActive ? 'text.primary' : 'text.secondary',
                opacity: isActive ? 1 : hasTimestamps ? 0.42 : 0.72,
                transform: isActive ? 'scale(1.04)' : 'scale(0.95)',
                transformOrigin: 'center center',
                transition:
                  'opacity 320ms ease, color 320ms ease, transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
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
              }}
            >
              <LyricSpans spans={line.spans} />
            </Box>
          );
        })}
      </Box>
    </Box>
  );

  if (!onExpand) {
    return content;
  }

  return (
    <ButtonBase
      onClick={onExpand}
      aria-label="展开完整歌词"
      sx={{
        position: 'relative',
        width: '100%',
        display: 'block',
        textAlign: 'center',
        borderRadius: 'inherit',
        '&:hover .koiro-lyrics-expand-hint': {
          opacity: 0.85,
        },
      }}
    >
      {content}
      <Box
        className="koiro-lyrics-expand-hint"
        aria-hidden
        sx={{
          position: 'absolute',
          top: 6,
          right: 8,
          display: 'flex',
          alignItems: 'center',
          color: 'text.secondary',
          opacity: 0.4,
          transition: 'opacity 200ms ease',
          pointerEvents: 'none',
        }}
      >
        <OpenInFullRounded sx={{ fontSize: 13 }} />
      </Box>
    </ButtonBase>
  );
});
