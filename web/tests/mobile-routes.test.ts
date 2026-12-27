import { describe, expect, test } from 'rstack/test';
import {
  getActiveTab,
  getMobileRouteMeta,
  getRefreshQueryKeys,
  isBottomNavVisible,
} from '../src/components/layout/mobile-routes';
import { queryKeys } from '../src/query/keys';

describe('mobile routes', () => {
  test('bottom nav visibility hides on form/editor/auth routes and shows on browse routes', () => {
    expect(isBottomNavVisible('/')).toBe(true);
    expect(isBottomNavVisible('/songs')).toBe(true);
    expect(isBottomNavVisible('/songs/abc')).toBe(true);
    expect(isBottomNavVisible('/playlists/p1')).toBe(true);
    expect(isBottomNavVisible('/me')).toBe(true);
    expect(isBottomNavVisible('/about')).toBe(true);
    expect(isBottomNavVisible('/admin')).toBe(true);

    expect(isBottomNavVisible('/upload')).toBe(false);
    expect(isBottomNavVisible('/songs/abc/edit')).toBe(false);
    expect(isBottomNavVisible('/songs/abc/edit/')).toBe(false);
    expect(isBottomNavVisible('/editor')).toBe(false);
    expect(isBottomNavVisible('/login')).toBe(false);
    expect(isBottomNavVisible('/auth/cli')).toBe(false);
  });

  test('active tab mapping covers primary tabs and nested pages', () => {
    expect(getActiveTab('/')).toBe('home');
    expect(getActiveTab('/songs')).toBe('songs');
    expect(getActiveTab('/songs/123')).toBe('songs');
    expect(getActiveTab('/playlists/')).toBe('playlists');
    expect(getActiveTab('/playlists/p1')).toBe('playlists');
    expect(getActiveTab('/me')).toBe('me');
    expect(getActiveTab('/mine/songs')).toBe('me');
    expect(getActiveTab('/profile')).toBe('me');
    expect(getActiveTab('/admin')).toBe('me');
    expect(getActiveTab('/about')).toBe('me');
    expect(getActiveTab('/search')).toBeNull();
    expect(getActiveTab('/staff')).toBeNull();
  });

  test('top bar meta disables search on home and shows search on other primary tabs', () => {
    expect(getMobileRouteMeta('/')).toMatchObject({
      isPrimaryTab: true,
      showSearch: false,
    });
    expect(getMobileRouteMeta('/songs')).toMatchObject({
      isPrimaryTab: true,
      showSearch: true,
    });
    expect(getMobileRouteMeta('/playlists')).toMatchObject({
      isPrimaryTab: true,
      showSearch: true,
    });
    expect(getMobileRouteMeta('/me')).toMatchObject({
      isPrimaryTab: true,
      showSearch: true,
    });
    expect(getMobileRouteMeta('/songs/123')).toMatchObject({
      isPrimaryTab: false,
      showSearch: false,
      backFallback: '/songs',
    });
    expect(getMobileRouteMeta('/about')).toMatchObject({
      isPrimaryTab: false,
      title: '关于 Koiro',
      backFallback: '/me',
    });
  });

  test('pull-to-refresh is disabled on home, forms, static pages, and empty search', () => {
    expect(getRefreshQueryKeys('/', '')).toBeNull();
    expect(getRefreshQueryKeys('/me', '')).toBeNull();
    expect(getRefreshQueryKeys('/about', '')).toBeNull();
    expect(getRefreshQueryKeys('/upload', '')).toBeNull();
    expect(getRefreshQueryKeys('/songs/123/edit', '')).toBeNull();
    expect(getRefreshQueryKeys('/editor', '')).toBeNull();
    expect(getRefreshQueryKeys('/login', '')).toBeNull();
    expect(getRefreshQueryKeys('/search', '')).toBeNull();
    expect(getRefreshQueryKeys('/search', '?q=   ')).toBeNull();

    expect(getRefreshQueryKeys('/search', '?q=ilem')).toEqual([['search']]);
    expect(getRefreshQueryKeys('/songs', '')).toEqual([queryKeys.songs]);
    expect(getRefreshQueryKeys('/songs/s1/', '')).toEqual([
      queryKeys.song('s1'),
    ]);
    expect(getRefreshQueryKeys('/playlists/p1', '')).toEqual([
      queryKeys.playlist('p1'),
      queryKeys.songs,
    ]);
    expect(getRefreshQueryKeys('/staff/ilem', '')).toEqual([
      queryKeys.staffMember('ilem'),
      queryKeys.songs,
    ]);
    expect(getRefreshQueryKeys('/admin', '')).toEqual([queryKeys.users]);
  });
});
