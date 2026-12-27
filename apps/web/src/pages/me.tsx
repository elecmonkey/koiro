import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import {
  Box,
  Button,
  Card,
  CardActionArea,
  Chip,
  Container,
  Divider,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import MusicNoteOutlinedIcon from '@mui/icons-material/MusicNoteOutlined';
import QueueMusicOutlinedIcon from '@mui/icons-material/QueueMusicOutlined';
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined';
import SystemUpdateAltRoundedIcon from '@mui/icons-material/SystemUpdateAltRounded';
import { hasPermission, PERMISSIONS } from '@koiro/shared';
import { UserAvatar } from '@/components/ui/user-avatar';
import { getPersistedDataStats, useCurrentUser, useLogout } from '@/query';
import {
  applyNativeUpdate,
  checkNativeUpdate,
  formatBytes,
  getNativeCacheOverview,
  getNativeUpdateState,
  subscribeNativeUpdateState,
  type NativeUpdateState,
} from '@/utils/native-shell';
import { pageTitle } from '@/utils/page-title';
import { useIsDesktop } from '@/utils/use-is-desktop';

interface MenuEntry {
  label: string;
  to: string;
  icon: ReactNode;
}

/** 移动端「我的」枢纽页：账号信息、按权限展开的管理入口、关于 Koiro 与退出登录 */
export default function MePage() {
  const isDesktop = useIsDesktop();
  const user = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();
  const [cacheSummary, setCacheSummary] = useState<string>('');
  const [updateState, setUpdateState] = useState<NativeUpdateState | null>(
    null,
  );
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);

  useEffect(() => {
    if (typeof __ANDROID_SHELL__ === 'undefined' || !__ANDROID_SHELL__) return;
    let active = true;
    const unsubscribe = subscribeNativeUpdateState((next) => {
      if (active) setUpdateState(next);
    });
    void (async () => {
      const [overview, dbStats, ota] = await Promise.all([
        getNativeCacheOverview(),
        getPersistedDataStats(),
        getNativeUpdateState(),
      ]);
      if (!active) return;
      const total =
        (overview?.audioBytes ?? 0) +
        (overview?.imageBytes ?? 0) +
        dbStats.bytes;
      setCacheSummary(formatBytes(total));
      if (ota) setUpdateState(ota);
    })();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleUpdateClick = async () => {
    if (typeof __ANDROID_SHELL__ === 'undefined' || !__ANDROID_SHELL__) return;
    if (updateState?.status === 'ready') {
      applyNativeUpdate();
      return;
    }
    if (
      updateState?.status === 'checking' ||
      updateState?.status === 'downloading'
    ) {
      return;
    }
    setUpdateState((prev) =>
      prev ? { ...prev, status: 'checking', message: '' } : prev,
    );
    const result = await checkNativeUpdate();
    if (!result) {
      setUpdateNotice('当前不在 Android 客户端环境');
      return;
    }
    setUpdateState(result);
    if (result.status === 'upToDate') {
      setUpdateNotice('当前已是最新版本');
    } else if (result.status === 'requiresApk') {
      setUpdateNotice('有新版本客户端，请更新 APK');
    } else if (result.status === 'error') {
      setUpdateNotice(result.message || '检查更新失败，请稍后重试');
    }
  };

  const shortVersion = updateState?.currentVersion
    ? (updateState.currentVersion.split('-').pop() ??
      updateState.currentVersion)
    : '';

  // 桌面端账号菜单在顶栏右上角，直接进入个人中心
  if (isDesktop) {
    return <Navigate to={user ? '/profile' : '/login'} replace />;
  }

  const manageEntries: MenuEntry[] = [];
  if (user && hasPermission(user, 'upload')) {
    manageEntries.push(
      {
        label: '我的歌曲',
        to: '/mine/songs',
        icon: <MusicNoteOutlinedIcon />,
      },
      {
        label: '我的歌单',
        to: '/mine/playlists',
        icon: <QueueMusicOutlinedIcon />,
      },
      {
        label: '上传歌曲',
        to: '/upload',
        icon: <CloudUploadOutlinedIcon />,
      },
    );
  }
  if (user && hasPermission(user, 'admin')) {
    manageEntries.push({
      label: '用户管理',
      to: '/admin',
      icon: <ManageAccountsOutlinedIcon />,
    });
  }

  return (
    <Box component="main" sx={{ pb: 4 }}>
      <title>{pageTitle('我的')}</title>
      <Container sx={{ pt: 2 }}>
        <Stack spacing={2}>
          {/* 账号资料卡 / 登录引导卡 */}
          {user ? (
            <Card variant="outlined">
              <CardActionArea component={Link} to="/profile">
                <Stack
                  direction="row"
                  spacing={2}
                  sx={{ p: 2, alignItems: 'center' }}
                >
                  <UserAvatar
                    id={user.id}
                    displayName={user.displayName}
                    avatarUrl={user.avatarUrl}
                    sx={{ width: 52, height: 52, fontSize: '1.2rem' }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle1" noWrap>
                      {user.displayName}
                    </Typography>
                    <Typography
                      variant="body2"
                      noWrap
                      sx={{ color: 'text.secondary' }}
                    >
                      {user.email}
                    </Typography>
                    <Stack
                      direction="row"
                      spacing={0.5}
                      useFlexGap
                      sx={{ flexWrap: 'wrap', mt: 0.75 }}
                    >
                      {user.permissions.map((permission) => (
                        <Chip
                          key={permission}
                          label={PERMISSIONS[permission]}
                          size="small"
                          variant="outlined"
                          sx={{ height: 20, fontSize: 11 }}
                        />
                      ))}
                    </Stack>
                  </Box>
                  <ChevronRightRoundedIcon sx={{ color: 'text.secondary' }} />
                </Stack>
              </CardActionArea>
            </Card>
          ) : (
            <Card variant="outlined">
              <Stack
                direction="row"
                spacing={2}
                sx={{
                  p: 2,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Box>
                  <Typography variant="subtitle1">未登录</Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    登录后可管理歌曲、歌单与个人设置
                  </Typography>
                </Box>
                <Button
                  component={Link}
                  to="/login"
                  variant="contained"
                  size="small"
                >
                  登录
                </Button>
              </Stack>
            </Card>
          )}

          {/* 音乐与管理入口 */}
          {manageEntries.length > 0 && (
            <Card variant="outlined">
              <List disablePadding>
                {manageEntries.map((entry, index) => (
                  <Box key={entry.to}>
                    {index > 0 && <Divider component="li" />}
                    <ListItemButton
                      component={Link}
                      to={entry.to}
                      sx={{ py: 1.5 }}
                    >
                      <ListItemIcon
                        sx={{ minWidth: 40, color: 'primary.main' }}
                      >
                        {entry.icon}
                      </ListItemIcon>
                      <ListItemText primary={entry.label} />
                      <ChevronRightRoundedIcon
                        sx={{ color: 'text.secondary', fontSize: 20 }}
                      />
                    </ListItemButton>
                  </Box>
                ))}
              </List>
            </Card>
          )}

          {/* 缓存管理、检查更新（仅 Android 壳打包时包含）与关于应用 */}
          <Card variant="outlined">
            <List disablePadding>
              {typeof __ANDROID_SHELL__ !== 'undefined' &&
                __ANDROID_SHELL__ && (
                  <>
                    <ListItemButton
                      component={Link}
                      to="/cache"
                      sx={{ py: 1.5 }}
                    >
                      <ListItemIcon
                        sx={{ minWidth: 40, color: 'primary.main' }}
                      >
                        <StorageOutlinedIcon />
                      </ListItemIcon>
                      <ListItemText primary="缓存管理" />
                      {cacheSummary && (
                        <Typography
                          variant="caption"
                          sx={{ color: 'text.secondary', mr: 0.5 }}
                        >
                          {cacheSummary}
                        </Typography>
                      )}
                      <ChevronRightRoundedIcon
                        sx={{ color: 'text.secondary', fontSize: 20 }}
                      />
                    </ListItemButton>
                    <Divider component="li" />
                    <ListItemButton
                      disabled={
                        updateState?.status === 'checking' ||
                        updateState?.status === 'downloading'
                      }
                      onClick={() => void handleUpdateClick()}
                      sx={{ py: 1.5 }}
                    >
                      <ListItemIcon
                        sx={{ minWidth: 40, color: 'primary.main' }}
                      >
                        <SystemUpdateAltRoundedIcon />
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          updateState?.status === 'ready'
                            ? '应用更新（新版本已就绪）'
                            : '检查更新'
                        }
                      />
                      {updateState?.status === 'ready' ? (
                        <Stack
                          direction="row"
                          spacing={0.75}
                          sx={{ alignItems: 'center', mr: 0.5 }}
                        >
                          <Box
                            sx={{
                              width: 8,
                              height: 8,
                              borderRadius: '50%',
                              bgcolor: 'primary.main',
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{ color: 'primary.main', fontWeight: 600 }}
                          >
                            点击更新
                          </Typography>
                        </Stack>
                      ) : updateState?.status === 'checking' ? (
                        <Typography
                          variant="caption"
                          sx={{ color: 'text.secondary', mr: 0.5 }}
                        >
                          检查中...
                        </Typography>
                      ) : updateState?.status === 'downloading' ? (
                        <Typography
                          variant="caption"
                          sx={{ color: 'primary.main', mr: 0.5 }}
                        >
                          下载中...
                        </Typography>
                      ) : updateState?.status === 'requiresApk' ? (
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'secondary.main',
                            fontWeight: 600,
                            mr: 0.5,
                          }}
                        >
                          请更新 APK
                        </Typography>
                      ) : (
                        shortVersion && (
                          <Typography
                            variant="caption"
                            sx={{ color: 'text.secondary', mr: 0.5 }}
                          >
                            {shortVersion}
                          </Typography>
                        )
                      )}
                      <ChevronRightRoundedIcon
                        sx={{ color: 'text.secondary', fontSize: 20 }}
                      />
                    </ListItemButton>
                    <Divider component="li" />
                  </>
                )}
              <ListItemButton component={Link} to="/about" sx={{ py: 1.5 }}>
                <ListItemIcon sx={{ minWidth: 40, color: 'text.secondary' }}>
                  <InfoOutlinedIcon />
                </ListItemIcon>
                <ListItemText primary="关于 Koiro" />
                <ChevronRightRoundedIcon
                  sx={{ color: 'text.secondary', fontSize: 20 }}
                />
              </ListItemButton>
            </List>
          </Card>

          {/* 退出登录 */}
          {user && (
            <Card variant="outlined">
              <ListItemButton
                disabled={logout.isPending}
                onClick={async () => {
                  await logout.mutateAsync();
                  void navigate('/login');
                }}
                sx={{
                  py: 1.5,
                  justifyContent: 'center',
                  color: 'error.main',
                  gap: 1,
                }}
              >
                <LogoutRoundedIcon fontSize="small" />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  退出登录
                </Typography>
              </ListItemButton>
            </Card>
          )}
        </Stack>
      </Container>
      <Snackbar
        open={updateNotice !== null}
        autoHideDuration={2500}
        message={updateNotice}
        onClose={() => setUpdateNotice(null)}
      />
    </Box>
  );
}
