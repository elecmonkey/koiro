import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useIsDesktop } from '@/utils/use-is-desktop';

/** 距离单位为 CSS px；指示器位移为手指拖动距离的一半 */
const INDICATOR_SIZE = 40;
const TRIGGER_AT = 60;
const MAX_PULL = 88;

/** 接口响应极快时也保留最低旋转时长，避免视觉闪烁 */
const MIN_SPIN_MS = 500;
const FAILURE_MS = 3000;

function canScrollUp(target: EventTarget | null, container: HTMLElement) {
  if (window.scrollY > 0) return true;
  for (
    let el = target instanceof Element ? target : null;
    el;
    el = el.parentElement
  ) {
    if (el.scrollTop > 0) return true;
    if (el === container) break;
  }
  return false;
}

export interface PullToRefreshProps {
  /** 刷新动作；抛出错误时显示失败轻提示 */
  onRefresh: () => Promise<void>;
  /** 设为 true 时禁用下拉手势（如首页或表单页） */
  disabled?: boolean;
  children: ReactNode;
}

/**
 * 移动端区域内下拉刷新（参考 Axiom 的实现）：
 * 仅在非桌面端触控且位于顶部时响应纵向拖动；拖动过程直接操作指示器样式，零重渲染。
 */
export function PullToRefresh({
  onRefresh,
  disabled = false,
  children,
}: PullToRefreshProps) {
  const isDesktop = useIsDesktop();
  const container = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLDivElement>(null);
  const onRefreshRef = useRef(onRefresh);
  const [phase, setPhase] = useState<'idle' | 'refreshing' | 'failed'>('idle');
  const refreshing = phase === 'refreshing';

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (phase !== 'failed') return;
    const timer = setTimeout(() => setPhase('idle'), FAILURE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    const area = container.current;
    if (!area || isDesktop || disabled || refreshing) return;

    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let pull = 0;

    // 直接写 DOM 样式，避免拖动每一帧触发 React 重渲染
    const show = (distance: number) => {
      pull = distance;
      const style = indicator.current?.style;
      if (!style) return;
      style.transition = pulling ? 'none' : '';
      style.transform = `translateY(${String(distance - INDICATOR_SIZE)}px) rotate(${String(distance * 4)}deg)`;
      style.opacity = String(Math.min(1, distance / TRIGGER_AT));
    };

    const stop = () => {
      start = null;
      pulling = false;
      show(0);
    };

    const onStart = (event: TouchEvent) => {
      stop();
      if (event.touches.length > 1) return;
      const { clientX: x, clientY: y } = event.touches[0];
      start = canScrollUp(event.target, area) ? null : { x, y };
    };

    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (dx === 0 && dy === 0) return;
        // 首帧确定手势方向：横向滑动或已无法拦截的滚动直接放行
        if (dy <= Math.abs(dx) || !event.cancelable) {
          start = null;
          return;
        }
        pulling = true;
        setPhase('idle');
      }
      event.preventDefault();
      show(Math.min(MAX_PULL, Math.max(0, dy / 2)));
    };

    const onEnd = () => {
      if (!pulling || pull < TRIGGER_AT) {
        stop();
        return;
      }
      pulling = false;
      show(TRIGGER_AT);
      setPhase('refreshing');
      void (async () => {
        const [result] = await Promise.allSettled([
          onRefreshRef.current(),
          new Promise((resolve) => setTimeout(resolve, MIN_SPIN_MS)),
        ]);
        show(0);
        setPhase(result.status === 'fulfilled' ? 'idle' : 'failed');
      })();
    };

    area.addEventListener('touchstart', onStart, { passive: true });
    area.addEventListener('touchmove', onMove, { passive: false });
    area.addEventListener('touchend', onEnd);
    area.addEventListener('touchcancel', stop);
    return () => {
      area.removeEventListener('touchstart', onStart);
      area.removeEventListener('touchmove', onMove);
      area.removeEventListener('touchend', onEnd);
      area.removeEventListener('touchcancel', stop);
    };
  }, [isDesktop, disabled, refreshing]);

  return (
    <Box
      ref={container}
      sx={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
      }}
    >
      {/* 零占位高度：指示器悬浮在内容之上，从顶栏下方滑出 */}
      {!disabled && (
        <Box
          sx={{
            pointerEvents: 'none',
            position: 'relative',
            zIndex: 20,
            display: { xs: 'flex', md: 'none' },
            height: 0,
            justifyContent: 'center',
          }}
        >
          <Box
            ref={indicator}
            role="status"
            aria-label={refreshing ? '正在刷新' : undefined}
            sx={{
              position: 'absolute',
              width: INDICATOR_SIZE,
              height: INDICATOR_SIZE,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              bgcolor: 'background.paper',
              color: 'primary.main',
              border: '1px solid rgba(31, 26, 22, 0.1)',
              boxShadow: '0 4px 14px rgba(31, 26, 22, 0.14)',
              transform: `translateY(${String(-INDICATOR_SIZE)}px)`,
              opacity: 0,
              transition: 'transform 200ms ease, opacity 200ms ease',
            }}
          >
            <RefreshRoundedIcon
              aria-hidden="true"
              sx={{
                fontSize: 22,
                animation: refreshing
                  ? 'koiroSpin 0.8s linear infinite'
                  : 'none',
              }}
            />
          </Box>
          {phase === 'failed' && (
            <Box
              role="alert"
              sx={{
                position: 'absolute',
                top: 12,
                px: 1.5,
                py: 0.75,
                borderRadius: 1.5,
                bgcolor: 'background.paper',
                border: '1px solid',
                borderColor: 'error.light',
                boxShadow: '0 6px 18px rgba(31, 26, 22, 0.12)',
              }}
            >
              <Typography variant="caption" color="error">
                刷新失败，请稍后重试
              </Typography>
            </Box>
          )}
        </Box>
      )}
      {children}
    </Box>
  );
}
