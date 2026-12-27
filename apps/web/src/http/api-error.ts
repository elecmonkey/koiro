import type { ApiError as ApiErrorBody, ErrorCode } from '@koiro/shared';

/** 请求失败：服务端的错误体为 `{ code, message }`；非 JSON 响应（如代理错误）时 code 为空 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | null,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function apiErrorFrom(status: number, body: string): ApiError {
  let parsed: Partial<ApiErrorBody> | null = null;
  try {
    parsed = JSON.parse(body) as Partial<ApiErrorBody>;
  } catch {
    // 非 JSON 响应，使用通用说明
  }
  return new ApiError(
    status,
    parsed?.code ?? null,
    parsed?.message ?? `请求失败（${String(status)}）`,
  );
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * 判断错误是否属于网络连接不可用（断网、DNS/TCP 失败、反向代理 502-504）。
 * 服务端明确返回的业务错误（如 401/403/404/422/500）返回 false。
 */
export function isNetworkError(error: unknown): boolean {
  if (!error || isAbortError(error)) return false;
  if (error instanceof ApiError) {
    return error.status >= 502 && error.status <= 504;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  return error instanceof TypeError;
}
