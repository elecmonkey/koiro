import type {
  PageQuery,
  PlaylistFilter,
  PlaylistId,
  PlaylistInput,
  PlaylistPatch,
  SongId,
} from '@koiro/shared';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  addPlaylistSongs,
  createPlaylist,
  deletePlaylist,
  fetchMyPlaylists,
  fetchPlaylist,
  fetchMyPlaylistOptions,
  fetchPlaylists,
  fetchRandomPlaylists,
  removePlaylistSong,
  reorderPlaylistSongs,
  updatePlaylist,
} from '@/api';
import { invalidateCatalog } from './invalidate';
import { queryKeys } from './keys';

export function usePlaylists(query: PageQuery & PlaylistFilter) {
  return useQuery({
    queryKey: queryKeys.playlistList(query),
    queryFn: ({ signal }) => fetchPlaylists(query, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** 「我的」：非 ADMIN 只看自己创建的歌单，ADMIN 看全部 */
export function useMyPlaylists(query: PageQuery & PlaylistFilter) {
  return useQuery({
    queryKey: queryKeys.myPlaylistList(query),
    queryFn: ({ signal }) => fetchMyPlaylists(query, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** 首页随机歌单保留 10 分钟，短时间切 Tab 回来不乱跳，隔一阵冷启动自然换新 */
const RANDOM_STALE_TIME_MS = 10 * 60 * 1000;

export function useRandomPlaylists() {
  return useQuery({
    queryKey: queryKeys.randomPlaylists,
    queryFn: ({ signal }) => fetchRandomPlaylists({ signal }),
    staleTime: RANDOM_STALE_TIME_MS,
  });
}

/** 能往里加歌的歌单：自己的，ADMIN 是全部 */
export function useMyPlaylistOptions({
  enabled = true,
}: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.myPlaylistOptions,
    queryFn: ({ signal }) => fetchMyPlaylistOptions({ signal }),
    enabled,
  });
}

export function usePlaylist(id: PlaylistId) {
  return useQuery({
    queryKey: queryKeys.playlist(id),
    queryFn: ({ signal }) => fetchPlaylist(id, { signal }),
  });
}

export function useCreatePlaylist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaylistInput) => createPlaylist(input),
    onSuccess: () => invalidateCatalog(client),
  });
}

export function useUpdatePlaylist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: PlaylistId; patch: PlaylistPatch }) =>
      updatePlaylist(id, patch),
    onSuccess: () => invalidateCatalog(client),
  });
}

export function useDeletePlaylist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: PlaylistId) => deletePlaylist(id),
    onSuccess: () => invalidateCatalog(client),
  });
}

export function useAddPlaylistSongs(id: PlaylistId) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (songIds: SongId[]) => addPlaylistSongs(id, { songIds }),
    onSuccess: () => invalidateCatalog(client),
  });
}

export function useReorderPlaylistSongs(id: PlaylistId) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (songIds: SongId[]) => reorderPlaylistSongs(id, { songIds }),
    onSuccess: () => invalidateCatalog(client),
  });
}

export function useRemovePlaylistSong(id: PlaylistId) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (songId: SongId) => removePlaylistSong(id, songId),
    onSuccess: () => invalidateCatalog(client),
  });
}
