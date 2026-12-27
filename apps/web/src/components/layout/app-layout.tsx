import { useCallback, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Box } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { FloatingPlayer } from '@/components/player';
import { PullToRefresh } from '@/components/ui/pull-to-refresh';
import { MobileHeaderProvider } from '@/stores/mobile-header';
import { NetworkProvider } from '@/stores/network';
import { PlayerProvider, usePlayer } from '@/stores/player';
import { getPrimaryTabIndex } from '@/utils/mobile-navigation';
import { useIsDesktop } from '@/utils/use-is-desktop';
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
import { NetworkBanner } from './network-banner';
import { OtaUpdateToast } from './ota-update-toast';

type TabSlideState = {
  pathname: string;
  direction: 'forward' | 'backward' | null;
};

function LayoutShell() {
  const { pathname, search } = useLocation();
  const queryClient = useQueryClient();
  const { track } = usePlayer();
  const isDesktop = useIsDesktop();

  // 仅在移动端四个主 Tab 之间互相切换时触发轻量方向滑入，完全不动顶栏和底栏
  const [slide, setSlide] = useState<TabSlideState>({
    pathname,
    direction: null,
  });
  if (slide.pathname !== pathname) {
    const prevIdx = getPrimaryTabIndex(slide.pathname);
    const nextIdx = getPrimaryTabIndex(pathname);
    const direction =
      !isDesktop && prevIdx !== null && nextIdx !== null && prevIdx !== nextIdx
        ? nextIdx > prevIdx
          ? 'forward'
          : 'backward'
        : null;
    setSlide({ pathname, direction });
  }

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

  const tabEnterClass =
    slide.direction === 'forward'
      ? 'koiro-tab-enter-forward'
      : slide.direction === 'backward'
        ? 'koiro-tab-enter-backward'
        : undefined;
  const tabContentKey = slide.direction !== null ? pathname : 'static';

  return (
    <>
      <Navbar />
      <MobileTopBar />
      <NetworkBanner />
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: { xs: 'calc(100dvh - 52px)', md: '100vh' },
          overflowX: 'clip',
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
          <Box key={tabContentKey} className={tabEnterClass}>
            <Outlet />
          </Box>
        </PullToRefresh>
        <Footer />
      </Box>
      <BottomNav />
      <FloatingPlayer />
      {typeof __ANDROID_SHELL__ !== 'undefined' && __ANDROID_SHELL__ && (
        <OtaUpdateToast />
      )}
      <ScrollRestoration />
    </>
  );
}

/** 所有页面共享的外壳：桌面端导航栏与页脚、移动端顶栏/底栏/下拉刷新、网络状态条与全局播放器 */
export function Layout() {
  return (
    <NetworkProvider>
      <PlayerProvider>
        <MobileHeaderProvider>
          <LayoutShell />
        </MobileHeaderProvider>
      </PlayerProvider>
    </NetworkProvider>
  );
}
