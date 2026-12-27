import { useEffect, useRef } from 'react';

/** 等前一个已关闭弹层的历史条目清理完再压入新的 */
let settled = Promise.resolve();

/** 弹出为弹层插入的额外历史条目，保留期间发生的 URL 变更 */
function removeEntry() {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      const state: unknown = window.history.state;
      const { href } = window.location;
      window.addEventListener(
        'popstate',
        (event) => {
          event.stopImmediatePropagation();
          window.history.replaceState(state, '', href);
          resolve();
        },
        { capture: true, once: true },
      );
      window.history.back();
    });
  });
}

/**
 * 让手机系统返回键 / 浏览器后退优先关闭当前打开的弹层（如播放面板），
 * 而不是直接离开当前页面。额外压入的历史条目对路由器透明，不引起底层页面重渲染。
 */
export function useBackToClose(
  open: boolean,
  onClose: () => void,
  canClose = true,
) {
  const latest = useRef({ onClose, canClose });
  useEffect(() => {
    latest.current = { onClose, canClose };
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    let hasEntry = false;

    const addEntry = () => {
      window.history.pushState(window.history.state, '');
      hasEntry = true;
    };

    const onPop = (event: PopStateEvent) => {
      if (!hasEntry) return;
      event.stopImmediatePropagation();
      hasEntry = false;
      if (latest.current.canClose) latest.current.onClose();
      else addEntry();
    };

    window.addEventListener('popstate', onPop, { capture: true });
    void (async () => {
      await settled;
      if (active) addEntry();
    })();

    return () => {
      active = false;
      window.removeEventListener('popstate', onPop, { capture: true });
      if (hasEntry) settled = removeEntry();
    };
  }, [open]);
}
