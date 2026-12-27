import { useEffect, useState } from 'react';
import { Button, Snackbar } from '@mui/material';
import { useLocation } from 'react-router';
import { usePlayer } from '@/stores/player';
import {
  applyNativeUpdate,
  getNativeUpdateState,
  markNativeBundleHealthy,
  subscribeNativeUpdateState,
  type NativeUpdateState,
} from '@/utils/native-shell';
import {
  BOTTOM_NAV_HEIGHT,
  MINI_PLAYER_HEIGHT,
  isBottomNavVisible,
} from './mobile-routes';

/**
 * Android 壳专用 OTA 更新通知条：
 * - 启动挂载即向原生层报平安（解除 5 秒自动回滚看门狗）
 * - 后台差量下载并校验完成后弹出克制 Toast，点「立即更新」瞬切新版
 */
export function OtaUpdateToast() {
  const { pathname } = useLocation();
  const { track } = usePlayer();
  const [toastState, setToastState] = useState<NativeUpdateState | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>('');

  useEffect(() => {
    markNativeBundleHealthy();

    const handleState = (state: NativeUpdateState) => {
      if (state.status === 'ready' || state.status === 'requiresApk') {
        setToastState(state);
      }
    };

    const unsubscribe = subscribeNativeUpdateState(handleState);
    void getNativeUpdateState().then((state) => {
      if (state) handleState(state);
      return undefined;
    });
    return unsubscribe;
  }, []);

  const versionKey =
    toastState?.status === 'ready'
      ? toastState.pendingVersion
      : toastState?.status === 'requiresApk'
        ? `apk-${String(toastState.shellVersion)}`
        : '';

  const open =
    toastState !== null && versionKey !== '' && dismissedVersion !== versionKey;

  const bottomOffset =
    (isBottomNavVisible(pathname) ? BOTTOM_NAV_HEIGHT : 0) +
    (track ? MINI_PLAYER_HEIGHT : 0) +
    12;

  return (
    <Snackbar
      open={open}
      autoHideDuration={8000}
      onClose={() => setDismissedVersion(versionKey)}
      message={
        toastState?.status === 'requiresApk'
          ? '有新版本客户端，请更新 APK'
          : '新版本已下载就绪'
      }
      action={
        toastState?.status === 'ready' ? (
          <Button
            size="small"
            color="inherit"
            onClick={() => applyNativeUpdate()}
            sx={{ fontWeight: 700, color: '#8de0cf' }}
          >
            立即更新
          </Button>
        ) : undefined
      }
      sx={{
        bottom: {
          xs: `calc(${String(bottomOffset)}px + env(safe-area-inset-bottom))`,
          md: 24,
        },
      }}
    />
  );
}
