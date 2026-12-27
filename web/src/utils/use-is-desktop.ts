import { useSyncExternalStore } from 'react';

/** 与 MUI 默认 md 断点（900px）保持一致：桌面端与移动端的切换边界 */
const DESKTOP_QUERY = '(min-width: 900px)';

const mediaQuery =
  typeof window !== 'undefined' ? window.matchMedia(DESKTOP_QUERY) : null;

function subscribe(onChange: () => void) {
  if (!mediaQuery) return () => {};
  mediaQuery.addEventListener('change', onChange);
  return () => mediaQuery.removeEventListener('change', onChange);
}

function getSnapshot() {
  return mediaQuery?.matches ?? true;
}

/** 仅在组件结构随端形态变化时使用；纯样式切换优先用 MUI 响应式 sx */
export function useIsDesktop() {
  return useSyncExternalStore(subscribe, getSnapshot, () => true);
}
