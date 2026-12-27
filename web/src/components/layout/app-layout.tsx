import { useCallback } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Box } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { FloatingPlayer } from '@/components/player';
import { PullToRefresh } from '@/components/ui/pull-to-refresh';
import { MobileHeaderProvider } from '@/stores/mobile-header';
import { PlayerProvider, usePlayer } from '@/stores/player';
import { BottomNav } from './bottom-nav';
import { Footer } from './footer';
import {
  BOTTOM_NAV_HEIGHT,
  MINI_PLAYER_HEIGHT,
  getRefreshQueryKeys,
  isBottomNavVisible,
} from './mobile-routes';
import { MobileTopBar } from './mobile-top-bar';
import { Navbar } from './navbar';

function LayoutShell() {
  const { pathname, search } = useLocation();
  const queryClient = useQueryClient();
  const { track } = usePlayer();

  const refreshKeys = getRefreshQueryKeys(pathname, search);
  const showBottomNav = isBottomNavVisible(pathname);
  const mobileBottomOffset =
    (showBottomNav ? BOTTOM_NAV_HEIGHT : 0) + (track ? MINI_PLAYER_HEIGHT : 0);

  const handleRefresh = useCallback(async () => {
    if (!refreshKeys) return;
    await Promise.all(
      refreshKeys.map((queryKey) =>
        queryClient.refetchQueries(
          { queryKey, type: 'active' },
          { throwOnError: true },
        ),
      ),
    );
  }, [queryClient, refreshKeys]);

  return (
    <>
      <Navbar />
      <MobileTopBar />
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: { xs: 'calc(100dvh - 52px)', md: '100vh' },
          pb: {
            xs: `calc(${String(mobileBottomOffset)}px + env(safe-area-inset-bottom))`,
            md: 0,
          },
        }}
      >
        <PullToRefresh
          onRefresh={handleRefresh}
          disabled={refreshKeys === null}
        >
          <Outlet />
        </PullToRefresh>
        <Footer />
      </Box>
      <BottomNav />
      <FloatingPlayer />
      <ScrollRestoration />
    </>
  );
}

/** 所有页面共享的外壳：桌面端导航栏与页脚、移动端顶栏/底栏/下拉刷新、全局播放器 */
export function Layout() {
  return (
    <PlayerProvider>
      <MobileHeaderProvider>
        <LayoutShell />
      </MobileHeaderProvider>
    </PlayerProvider>
  );
}
