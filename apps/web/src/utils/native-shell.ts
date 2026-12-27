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
}

declare global {
  interface Window {
    KoiroShell?: AndroidShellBridge;
    __koiroBridgeResolve?: (callId: string, payloadJson: string) => void;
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

function invokeNativeOverview(
  invoke: (bridge: AndroidShellBridge, callId: string) => void,
): Promise<NativeCacheOverview | null> {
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
    }, 10_000);

    pendingCalls.set(callId, (payloadJson) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(payloadJson) as NativeCacheOverview);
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
