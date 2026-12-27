import type { Session } from '@koiro/shared';
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/http';
import { clearNativeAudioCacheQuiet } from '@/utils/native-shell';
import { queryKeys } from './keys';
import { CACHE_MAX_AGE_MS, clearPersistedCache } from './persist';

/** 4xx 或明确断网时不浪费时间重试；弱网抖动重试 1 次 */
function shouldRetry(failureCount: number, error: unknown) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 1;
}

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // 任何请求遇到 401 说明登录已失效：清掉本地持久化与会话，路由守卫随之跳转登录页
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) {
          void clearPersistedCache();
          if (typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__) {
            clearNativeAudioCacheQuiet();
          }
          client.setQueryData<Session>(queryKeys.session, (session) =>
            session ? { ...session, user: null } : session,
          );
          client.removeQueries({
            predicate: (query) => query.queryKey[0] !== 'session',
          });
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: CACHE_MAX_AGE_MS,
        // 离线时仍允许尝试请求并快速失败，确保重试按钮与网络状态 Banner 能即时响应
        networkMode: 'always',
        retry: shouldRetry,
        refetchOnWindowFocus: false,
      },
      mutations: {
        networkMode: 'always',
        retry: false,
      },
    },
  });
  return client;
}
