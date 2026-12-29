export interface CachedAudioItem {
  versionId: string;
  songId: string;
  title: string;
  artist: string;
  versionName: string;
  bytes: number;
  lastUsedAt: number;
}

export interface NativeCacheOverview {
  audioBytes: number;
  audioLimitBytes: number;
  audioItems: CachedAudioItem[];
  imageBytes: number;
  imageCount: number;
  imageLimitBytes: number;
}

export type NativeUpdateStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'ready'
  | 'upToDate'
  | 'requiresApk'
  | 'error';

export interface NativeUpdateState {
  status: NativeUpdateStatus;
  currentVersion: string;
  pendingVersion: string;
  shellVersion: number;
  message: string;
}

export type NativeMediaState = 'playing' | 'paused' | 'buffering' | 'stopped';
export type NativeMediaCommand = 'play' | 'pause' | 'stop' | 'seek';

export interface NativeMediaSessionPayload {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  state: NativeMediaState;
  positionMs: number;
  durationMs: number;
}

interface AndroidShellBridge {
  recordTrackMeta?: (
    versionId: string,
    songId: string,
    title: string,
    artist: string,
    versionName: string,
  ) => void;
  getCacheOverview?: (callId: string) => void;
  deleteAudioItem?: (callId: string, versionId: string) => void;
  clearAudioCache?: (callId: string) => void;
  clearImageCache?: (callId: string) => void;
  clearAllMediaCache?: (callId: string) => void;
  markBundleHealthy?: () => void;
  getUpdateState?: (callId: string) => void;
  checkForUpdate?: (callId: string) => void;
  applyUpdate?: () => void;
  syncMediaSession?: (payloadJson: string) => void;
}

declare global {
  interface Window {
    KoiroShell?: AndroidShellBridge;
    __koiroBridgeResolve?: (callId: string, payloadJson: string) => void;
    __koiroUpdateStateChanged?: (payloadJson: string) => void;
    __koiroMediaCommand?: (action: string, positionMs: number) => void;
  }
}

const pendingCalls = new Map<string, (payloadJson: string) => void>();
let nextCallSeq = 1;

function ensureResolver() {
  if (typeof window === 'undefined' || window.__koiroBridgeResolve) return;
  window.__koiroBridgeResolve = (callId: string, payloadJson: string) => {
    const resolve = pendingCalls.get(callId);
    if (!resolve) return;
    pendingCalls.delete(callId);
    resolve(payloadJson);
  };
}

function invokeNativeJson<T>(
  invoke: (bridge: AndroidShellBridge, callId: string) => void,
  timeoutMs = 10_000,
): Promise<T | null> {
  if (typeof window === 'undefined' || !window.KoiroShell) {
    return Promise.resolve(null);
  }
  ensureResolver();
  const bridge = window.KoiroShell;
  const callId = `koiro_${String(nextCallSeq++)}`;

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(callId);
      resolve(null);
    }, timeoutMs);

    pendingCalls.set(callId, (payloadJson) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(payloadJson) as T);
      } catch {
        resolve(null);
      }
    });

    try {
      invoke(bridge, callId);
    } catch {
      clearTimeout(timer);
      pendingCalls.delete(callId);
      resolve(null);
    }
  });
}

function invokeNativeOverview(
  invoke: (bridge: AndroidShellBridge, callId: string) => void,
): Promise<NativeCacheOverview | null> {
  return invokeNativeJson<NativeCacheOverview>(invoke);
}

export function hasNativeShell(): boolean {
  return typeof window !== 'undefined' && Boolean(window.KoiroShell);
}

export function recordNativeTrackMeta(track: {
  versionId: string;
  songId: string;
  title: string;
  artist: string;
  versionName: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.KoiroShell?.recordTrackMeta?.(
      track.versionId,
      track.songId,
      track.title,
      track.artist,
      track.versionName,
    );
  } catch {
    // ignore
  }
}

export function clearNativeAudioCacheQuiet() {
  if (typeof window === 'undefined') return;
  try {
    window.KoiroShell?.clearAudioCache?.('');
  } catch {
    // ignore
  }
}

export function getNativeCacheOverview(): Promise<NativeCacheOverview | null> {
  return invokeNativeOverview((bridge, callId) =>
    bridge.getCacheOverview?.(callId),
  );
}

export function deleteNativeAudioItem(
  versionId: string,
): Promise<NativeCacheOverview | null> {
  return invokeNativeOverview((bridge, callId) =>
    bridge.deleteAudioItem?.(callId, versionId),
  );
}

export function clearNativeAudioCache(): Promise<NativeCacheOverview | null> {
  return invokeNativeOverview((bridge, callId) =>
    bridge.clearAudioCache?.(callId),
  );
}

export function clearNativeImageCache(): Promise<NativeCacheOverview | null> {
  return invokeNativeOverview((bridge, callId) =>
    bridge.clearImageCache?.(callId),
  );
}

export function clearAllNativeMediaCache(): Promise<NativeCacheOverview | null> {
  return invokeNativeOverview((bridge, callId) =>
    bridge.clearAllMediaCache?.(callId),
  );
}

const updateListeners = new Set<(state: NativeUpdateState) => void>();

export function markNativeBundleHealthy() {
  if (typeof window === 'undefined') return;
  try {
    window.KoiroShell?.markBundleHealthy?.();
  } catch {
    // ignore
  }
}

export function getNativeUpdateState(): Promise<NativeUpdateState | null> {
  return invokeNativeJson<NativeUpdateState>((bridge, callId) =>
    bridge.getUpdateState?.(callId),
  );
}

export function checkNativeUpdate(): Promise<NativeUpdateState | null> {
  return invokeNativeJson<NativeUpdateState>(
    (bridge, callId) => bridge.checkForUpdate?.(callId),
    30_000,
  );
}

const JUST_UPDATED_KEY = 'koiro-ota-just-updated';

export function hasJustUpdatedFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(JUST_UPDATED_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearJustUpdatedFlag() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(JUST_UPDATED_KEY);
  } catch {
    // ignore
  }
}

export function applyNativeUpdate() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(JUST_UPDATED_KEY, '1');
  } catch {
    // ignore
  }
  try {
    window.KoiroShell?.applyUpdate?.();
  } catch {
    // ignore
  }
}

export function subscribeNativeUpdateState(
  listener: (state: NativeUpdateState) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  updateListeners.add(listener);
  if (!window.__koiroUpdateStateChanged) {
    window.__koiroUpdateStateChanged = (payloadJson: string) => {
      try {
        const parsed = JSON.parse(payloadJson) as NativeUpdateState;
        for (const cb of updateListeners) cb(parsed);
      } catch {
        // ignore
      }
    };
  }
  return () => {
    updateListeners.delete(listener);
  };
}

const mediaCommandListeners = new Set<
  (action: NativeMediaCommand, positionMs: number) => void
>();

export function hasNativeMediaSession(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.KoiroShell?.syncMediaSession === 'function'
  );
}

export function syncNativeMediaSession(payload: NativeMediaSessionPayload) {
  if (!hasNativeMediaSession()) return;
  try {
    window.KoiroShell?.syncMediaSession?.(JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function subscribeNativeMediaCommand(
  listener: (action: NativeMediaCommand, positionMs: number) => void,
): () => void {
  if (!hasNativeMediaSession()) return () => {};
  mediaCommandListeners.add(listener);
  if (!window.__koiroMediaCommand) {
    window.__koiroMediaCommand = (action: string, positionMs: number) => {
      for (const cb of mediaCommandListeners) {
        cb(action as NativeMediaCommand, positionMs);
      }
    };
  }
  return () => {
    mediaCommandListeners.delete(listener);
  };
}

/** 将字节数格式化为易读体积 */
export function formatBytes(bytes: number): string {
  if (!isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unit]}`;
}
