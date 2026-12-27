import { type MouseEvent } from 'react';
import { type Location, useLocation, useNavigate } from 'react-router';

const HOME = '/';

/** 记录当前历史条目下方是否压着首页，实现类似 Android 底部导航的扁平返回栈 */
interface TabHistoryState {
  overHome?: boolean;
}

const PRIMARY_TAB_INDEX: Record<string, number> = {
  '/': 0,
  '/songs': 1,
  '/playlists': 2,
  '/me': 3,
};

const PRIMARY_TABS = new Set(Object.keys(PRIMARY_TAB_INDEX));

/** 记住每个主 Tab 上次的查询串（如页码），切回来时还原 */
const tabSearch = new Map<string, string>();

type SlideDirection = 'forward' | 'backward';

let pendingPopResolve: (() => void) | null = null;
let clearSlideTimer: ReturnType<typeof setTimeout> | null = null;
let slideSeq = 0;

function clearSlideAttributeIfCurrent(seq: number) {
  if (slideSeq !== seq) return;
  if (clearSlideTimer !== null) {
    clearTimeout(clearSlideTimer);
    clearSlideTimer = null;
  }
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.tabSlide;
  }
}

function scheduleClearSlide(seq: number, delayMs: number) {
  if (clearSlideTimer !== null) {
    clearTimeout(clearSlideTimer);
  }
  clearSlideTimer = setTimeout(() => {
    clearSlideAttributeIfCurrent(seq);
  }, delayMs);
}

/** LayoutShell 在路由提交到 DOM 后调用，用于同步 navigate(-1) 的快照时机并在动画结束后清理标记 */
export function notifyTabTransitionCommit() {
  if (pendingPopResolve) {
    const resolve = pendingPopResolve;
    pendingPopResolve = null;
    resolve();
  }
  if (
    typeof document !== 'undefined' &&
    document.documentElement.dataset.tabSlide
  ) {
    scheduleClearSlide(slideSeq, 320);
  }
}

function getTabSlideDirection(from: string, to: string): SlideDirection | null {
  const fromIdx = PRIMARY_TAB_INDEX[from];
  const toIdx = PRIMARY_TAB_INDEX[to];
  if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) {
    return null;
  }
  return toIdx > fromIdx ? 'forward' : 'backward';
}

function canUseTabViewTransition(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  if (typeof document.startViewTransition !== 'function') {
    return false;
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  return true;
}

function setSlideAttribute(direction: SlideDirection): number {
  slideSeq += 1;
  const seq = slideSeq;
  document.documentElement.dataset.tabSlide = direction;
  // 兜底清理：即使导航被取消也不会残留 data-tab-slide
  scheduleClearSlide(seq, 3000);
  return seq;
}

/**
 * 底部四格 Tab 的点击导航（借鉴 Axiom）：
 * - 在同一 Tab 根目录再次点击 → 平滑回到页面顶部
 * - 在其他主 Tab 之间切换 → replace，不把返回栈堆成几十层，并带左右滑动 View Transition
 * - 从任意主 Tab 按返回键 → 回到首页，再按一次退出应用
 */
export function useTabClick() {
  const navigate = useNavigate();
  const location = useLocation() as Location<TabHistoryState | null>;
  const { pathname, search } = location;
  const overHome = Boolean(location.state?.overHome);

  return (event: MouseEvent, to: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();

    if (pathname === to) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (PRIMARY_TABS.has(pathname)) {
      tabSearch.set(pathname, search);
    }

    const slideDir = getTabSlideDirection(pathname, to);
    const useTransition = slideDir !== null && canUseTabViewTransition();

    // 在非首页的主 Tab 切回首页时，如果下面压着首页就直接回退，不重复压栈
    if (to === HOME && PRIMARY_TABS.has(pathname) && overHome) {
      if (useTransition) {
        const seq = setSlideAttribute(slideDir);
        const transition = document.startViewTransition(
          () =>
            new Promise<void>((resolve) => {
              pendingPopResolve = resolve;
              void navigate(-1);
              setTimeout(resolve, 150);
            }),
        );
        void transition.finished.finally(() => {
          clearSlideAttributeIfCurrent(seq);
        });
      } else {
        void navigate(-1);
      }
      return;
    }

    const target = { pathname: to, search: tabSearch.get(to) ?? '' };

    if (useTransition) {
      setSlideAttribute(slideDir);
    }

    if (pathname === HOME) {
      void navigate(target, {
        state: { overHome: true } satisfies TabHistoryState,
        viewTransition: useTransition,
      });
      return;
    }

    if (PRIMARY_TABS.has(pathname)) {
      void navigate(target, {
        replace: true,
        state: { overHome } satisfies TabHistoryState,
        viewTransition: useTransition,
      });
      return;
    }

    // 从深层内页切到底部 Tab：直接跳到目标 Tab，不误记 overHome（避免后续点首页时退回旧内页）
    void navigate(target, {
      state: { overHome: false } satisfies TabHistoryState,
    });
  };
}

/**
 * 二级页返回按钮：有站内浏览历史时直接后退一步，
 * 直接通过分享链接/刷新落地时回退到指定的默认上级路由。
 */
export function useSmartBack(fallback: string) {
  const navigate = useNavigate();

  return () => {
    const idx =
      typeof window !== 'undefined' &&
      typeof window.history.state === 'object' &&
      window.history.state !== null &&
      'idx' in window.history.state
        ? Number((window.history.state as { idx?: unknown }).idx)
        : 0;
    if (idx > 0) {
      void navigate(-1);
    } else {
      void navigate(fallback, { replace: true });
    }
  };
}
