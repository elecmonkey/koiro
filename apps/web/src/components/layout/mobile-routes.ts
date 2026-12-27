import type { QueryKey } from '@tanstack/react-query';
import { queryKeys } from '@/query';

export type BottomTabKey = 'home' | 'songs' | 'playlists' | 'me';

export const BOTTOM_NAV_HEIGHT = 56;
export const MINI_PLAYER_HEIGHT = 58;

/** 沉浸式表单、编辑器、登录页：隐藏底部四格，避免误触与挤压输入法空间 */
const HIDDEN_BOTTOM_NAV_PATTERNS = [
  /^\/upload$/,
  /^\/songs\/[^/]+\/edit$/,
  /^\/editor$/,
  /^\/login$/,
  /^\/auth\/cli$/,
];

function normalizePath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function isBottomNavVisible(pathname: string): boolean {
  const path = normalizePath(pathname);
  return !HIDDEN_BOTTOM_NAV_PATTERNS.some((pattern) => pattern.test(path));
}

export function getActiveTab(pathname: string): BottomTabKey | null {
  const path = normalizePath(pathname);
  if (path === '/') return 'home';
  if (path === '/songs' || path.startsWith('/songs/')) return 'songs';
  if (path === '/playlists' || path.startsWith('/playlists/')) {
    return 'playlists';
  }
  if (
    path === '/me' ||
    path === '/profile' ||
    path === '/admin' ||
    path === '/about' ||
    (typeof __ANDROID_SHELL__ !== 'undefined' &&
      __ANDROID_SHELL__ &&
      path === '/cache') ||
    path.startsWith('/mine')
  ) {
    return 'me';
  }
  return null;
}

export interface MobileRouteMeta {
  /** 是否是一级 Tab 页：一级页显示标题/品牌，二级页显示返回箭头 */
  isPrimaryTab: boolean;
  /** 顶栏默认标题（页面也可通过 useMobileHeader 动态覆盖） */
  title: string;
  /** 顶栏右侧是否显示搜索图标（首页已有大搜索框，不重复展示） */
  showSearch: boolean;
  /** 二级页无站内历史时点击返回箭头的回退地址 */
  backFallback: string;
}

export function getMobileRouteMeta(rawPathname: string): MobileRouteMeta {
  const pathname = normalizePath(rawPathname);
  if (pathname === '/') {
    return {
      isPrimaryTab: true,
      title: 'Koiro',
      showSearch: false,
      backFallback: '/',
    };
  }
  if (pathname === '/songs') {
    return {
      isPrimaryTab: true,
      title: '全部歌曲',
      showSearch: true,
      backFallback: '/',
    };
  }
  if (pathname === '/playlists') {
    return {
      isPrimaryTab: true,
      title: '播放列表',
      showSearch: true,
      backFallback: '/',
    };
  }
  if (pathname === '/me') {
    return {
      isPrimaryTab: true,
      title: '我的',
      showSearch: true,
      backFallback: '/',
    };
  }
  if (/^\/songs\/[^/]+\/edit$/.test(pathname)) {
    const songId = pathname.split('/')[2] ?? '';
    return {
      isPrimaryTab: false,
      title: '编辑歌曲',
      showSearch: false,
      backFallback: songId ? `/songs/${songId}` : '/songs',
    };
  }
  if (pathname.startsWith('/songs/')) {
    return {
      isPrimaryTab: false,
      title: '歌曲详情',
      showSearch: false,
      backFallback: '/songs',
    };
  }
  if (pathname.startsWith('/playlists/')) {
    return {
      isPrimaryTab: false,
      title: '播放列表',
      showSearch: false,
      backFallback: '/playlists',
    };
  }
  if (pathname === '/search') {
    return {
      isPrimaryTab: false,
      title: '搜索',
      showSearch: false,
      backFallback: '/',
    };
  }
  if (pathname === '/staff') {
    return {
      isPrimaryTab: false,
      title: 'Staff',
      showSearch: true,
      backFallback: '/',
    };
  }
  if (pathname.startsWith('/staff/')) {
    return {
      isPrimaryTab: false,
      title: decodeURIComponent(pathname.slice('/staff/'.length)),
      showSearch: false,
      backFallback: '/staff',
    };
  }
  if (pathname === '/languages') {
    return {
      isPrimaryTab: false,
      title: '语种云',
      showSearch: true,
      backFallback: '/',
    };
  }
  if (pathname.startsWith('/languages/')) {
    return {
      isPrimaryTab: false,
      title: '语种歌曲',
      showSearch: false,
      backFallback: '/languages',
    };
  }
  if (pathname === '/mine/songs' || pathname === '/mine/playlists') {
    return {
      isPrimaryTab: false,
      title: '我的音乐',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (pathname.startsWith('/mine/playlists/')) {
    return {
      isPrimaryTab: false,
      title: '管理歌单',
      showSearch: false,
      backFallback: '/mine/playlists',
    };
  }
  if (pathname === '/profile') {
    return {
      isPrimaryTab: false,
      title: '个人中心',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (pathname === '/admin') {
    return {
      isPrimaryTab: false,
      title: '用户管理',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (pathname === '/about') {
    return {
      isPrimaryTab: false,
      title: '关于 Koiro',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (
    typeof __ANDROID_SHELL__ !== 'undefined' &&
    __ANDROID_SHELL__ &&
    pathname === '/cache'
  ) {
    return {
      isPrimaryTab: false,
      title: '缓存管理',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (pathname === '/upload') {
    return {
      isPrimaryTab: false,
      title: '上传歌曲',
      showSearch: false,
      backFallback: '/songs',
    };
  }
  if (pathname === '/editor') {
    return {
      isPrimaryTab: false,
      title: '歌词编辑器',
      showSearch: false,
      backFallback: '/me',
    };
  }
  if (pathname === '/login') {
    return {
      isPrimaryTab: false,
      title: '登录',
      showSearch: false,
      backFallback: '/',
    };
  }
  if (pathname === '/auth/cli') {
    return {
      isPrimaryTab: false,
      title: 'CLI 登录授权',
      showSearch: false,
      backFallback: '/me',
    };
  }
  return {
    isPrimaryTab: false,
    title: 'Koiro',
    showSearch: false,
    backFallback: '/',
  };
}

/**
 * 返回当前路由下拉刷新时需要重新拉取的活跃 TanStack Query key 列表。
 * 返回 null 表示该页面禁用下拉刷新（如自带「换一批」的首页、表单/编辑页、静态入口页）。
 */
export function getRefreshQueryKeys(
  rawPathname: string,
  search: string,
): readonly QueryKey[] | null {
  const pathname = normalizePath(rawPathname);
  if (
    pathname === '/' ||
    pathname === '/me' ||
    pathname === '/about' ||
    (typeof __ANDROID_SHELL__ !== 'undefined' &&
      __ANDROID_SHELL__ &&
      pathname === '/cache') ||
    pathname === '/upload' ||
    pathname === '/editor' ||
    pathname === '/login' ||
    pathname === '/auth/cli' ||
    pathname === '/denied' ||
    /^\/songs\/[^/]+\/edit$/.test(pathname)
  ) {
    return null;
  }

  if (pathname === '/songs' || pathname === '/mine/songs') {
    return [queryKeys.songs];
  }
  if (pathname.startsWith('/songs/')) {
    const id = pathname.slice('/songs/'.length);
    return [queryKeys.song(id)];
  }
  if (pathname === '/playlists' || pathname === '/mine/playlists') {
    return [queryKeys.playlists];
  }
  if (pathname.startsWith('/playlists/')) {
    const id = pathname.slice('/playlists/'.length);
    return [queryKeys.playlist(id), queryKeys.songs];
  }
  if (pathname.startsWith('/mine/playlists/')) {
    const id = pathname.slice('/mine/playlists/'.length);
    return [queryKeys.playlist(id), queryKeys.songs];
  }
  if (pathname === '/search') {
    const q = new URLSearchParams(search).get('q')?.trim();
    return q ? [['search']] : null;
  }
  if (pathname === '/staff') {
    return [queryKeys.staff];
  }
  if (pathname.startsWith('/staff/')) {
    const name = decodeURIComponent(pathname.slice('/staff/'.length));
    return [queryKeys.staffMember(name), queryKeys.songs];
  }
  if (pathname === '/languages') {
    return [queryKeys.languages];
  }
  if (pathname.startsWith('/languages/')) {
    return [queryKeys.songs];
  }
  if (pathname === '/profile') {
    return [queryKeys.profile, queryKeys.session];
  }
  if (pathname === '/admin') {
    return [queryKeys.users];
  }

  return null;
}
