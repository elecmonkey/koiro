import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isNetworkError } from '@/http';

export type NetworkStatus = 'online' | 'offline' | 'recovered';

interface NetworkContextValue {
  status: NetworkStatus;
  retrying: boolean;
  retry: () => Promise<void>;
}

const RECOVERED_DISPLAY_MS = 2200;

const NetworkContext = createContext<NetworkContextValue | null>(null);

export function useNetworkStatus(): NetworkContextValue {
  const ctx = useContext(NetworkContext);
  if (!ctx) {
    throw new Error('useNetworkStatus must be used within NetworkProvider');
  }
  return ctx;
}

/**
 * 全局网络状态追踪：
 * - 监听浏览器 online/offline 事件与 TanStack Query 网络类报错
 * - 从离线恢复后自动静默刷新当前页活跃查询，并短暂显示「网络已恢复」
 */
export function NetworkProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<NetworkStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine
      ? 'offline'
      : 'online',
  );
  const [retrying, setRetrying] = useState(false);
  const statusRef = useRef<NetworkStatus>(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const markRecovered = useCallback(() => {
    if (statusRef.current === 'offline') {
      setStatus('recovered');
    }
  }, []);

  // 恢复提示停留片刻后自动收起
  useEffect(() => {
    if (status !== 'recovered') return;
    const timer = setTimeout(() => setStatus('online'), RECOVERED_DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [status]);

  // 监听设备网络通断事件
  useEffect(() => {
    const onOffline = () => setStatus('offline');
    const onOnline = () => {
      markRecovered();
      void queryClient.refetchQueries({ type: 'active' });
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [markRecovered, queryClient]);

  // 监听所有查询与变更的网络成败（区分断网 vs 404/401 等业务错误）
  useEffect(() => {
    const unsubQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'error') {
        if (isNetworkError(event.action.error)) {
          setStatus('offline');
        }
      } else if (event.action.type === 'success') {
        if (typeof navigator === 'undefined' || navigator.onLine) {
          markRecovered();
        }
      }
    });

    const unsubMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'error' && isNetworkError(event.action.error)) {
        setStatus('offline');
      } else if (event.action.type === 'success') {
        if (typeof navigator === 'undefined' || navigator.onLine) {
          markRecovered();
        }
      }
    });

    return () => {
      unsubQueries();
      unsubMutations();
    };
  }, [markRecovered, queryClient]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      await queryClient.refetchQueries({ type: 'active' });
    } finally {
      setRetrying(false);
    }
  }, [queryClient]);

  return (
    <NetworkContext.Provider value={{ status, retrying, retry }}>
      {children}
    </NetworkContext.Provider>
  );
}
