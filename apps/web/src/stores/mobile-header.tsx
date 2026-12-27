import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';

export interface MobileHeaderOverride {
  /** 动态覆盖移动端顶栏标题（如歌曲名、歌单名） */
  title?: string;
  /** 移动端顶栏右侧的页面专属操作（如歌曲页的上传按钮、歌单页的新建按钮） */
  action?: ReactNode;
}

interface MobileHeaderContextValue {
  override: MobileHeaderOverride;
  setOverride: (next: MobileHeaderOverride) => void;
}

const MobileHeaderContext = createContext<MobileHeaderContextValue | null>(
  null,
);

export function MobileHeaderProvider({ children }: { children: ReactNode }) {
  const [override, setOverride] = useState<MobileHeaderOverride>({});
  return (
    <MobileHeaderContext.Provider value={{ override, setOverride }}>
      {children}
    </MobileHeaderContext.Provider>
  );
}

export function useMobileHeaderValue() {
  const ctx = useContext(MobileHeaderContext);
  return ctx?.override ?? {};
}

/** 页面用来向移动端顶栏注册动态标题或右侧操作，卸载时自动清理 */
export function useMobileHeader(config: MobileHeaderOverride) {
  const ctx = useContext(MobileHeaderContext);
  const setOverride = ctx?.setOverride;
  const { title, action } = config;

  useLayoutEffect(() => {
    if (!setOverride) return;
    setOverride({ title, action });
    return () => setOverride({});
  }, [setOverride, title, action]);
}
