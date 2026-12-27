import { useEffect, useState } from 'react';
import { Button, Snackbar } from '@mui/material';
import { useLocation } from 'react-router';
import { usePlayer } from '@/stores/player';
import {
  applyNativeUpdate,
  clearJustUpdatedFlag,
  getNativeUpdateState,
  hasJustUpdatedFlag,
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
 * - 后台差量下载并校验完成后弹出克制 Toast，点「更新」瞬切新版
 * - 手动点「更新」重载完成后，弹出短暂「已更新」确认提示
 */
export function OtaUpdateToast() {
  const { pathname } = useLocation();
  const { track } = usePlayer();
  const [toastState, setToastState] = useState<NativeUpdateState | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>('');
  const [justUpdated, setJustUpdated] = useState(hasJustUpdatedFlag);

  useEffect(() => {
    if (justUpdated) clearJustUpdatedFlag();
  }, [justUpdated]);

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

  const updateOpen =
    toastState !== null && versionKey !== '' && dismissedVersion !== versionKey;

  const bottomOffset =
    (isBottomNavVisible(pathname) ? BOTTOM_NAV_HEIGHT : 0) +
    (track ? MINI_PLAYER_HEIGHT : 0) +
    12;

  const snackbarSx = {
    bottom: {
      xs: `calc(${String(bottomOffset)}px + env(safe-area-inset-bottom))`,
      md: 24,
    },
  };

  if (justUpdated) {
    return (
      <Snackbar
        open
        autoHideDuration={2200}
        onClose={() => setJustUpdated(false)}
        message="已更新"
        sx={snackbarSx}
      />
    );
  }

  return (
    <Snackbar
      open={updateOpen}
      autoHideDuration={8000}
      onClose={() => setDismissedVersion(versionKey)}
      message={toastState?.status === 'requiresApk' ? '请更新 APK' : '有新版本'}
      action={
        toastState?.status === 'ready' ? (
          <Button
            size="small"
            color="inherit"
            onClick={() => applyNativeUpdate()}
            sx={{ fontWeight: 700, color: '#8de0cf' }}
          >
            更新
          </Button>
        ) : undefined
      }
      sx={snackbarSx}
    />
  );
}
