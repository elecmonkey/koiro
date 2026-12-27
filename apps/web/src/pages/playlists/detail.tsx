import { useState } from 'react';
import { useParams } from 'react-router';
import { canManage } from '@koiro/shared';
import { Box, Container } from '@mui/material';
import { PlaylistHeader } from '@/components/playlist/playlist-header';
import { SongList } from '@/components/song/song-list';
import { ListPagination } from '@/components/ui/list-pagination';
import { OwnerFooter } from '@/components/ui/owner-footer';
import { PageState } from '@/components/ui/page-state';
import { useCurrentUser, usePlaylist, useSongs } from '@/query';
import { useMobileHeader } from '@/stores/mobile-header';
import { pageTitle } from '@/utils/page-title';

export default function PlaylistDetailPage() {
  const { id = '' } = useParams();
  const [page, setPage] = useState(1);
  const user = useCurrentUser();
  const playlist = usePlaylist(id);
  const songs = useSongs({ playlist: id, page });
  const canEdit = canManage(user, playlist.data?.owner?.id);

  useMobileHeader({ title: playlist.data?.name });

  return (
    <Box component="main" sx={{ pb: { xs: 4, md: 8 } }}>
      <title>{pageTitle(playlist.data?.name ?? '播放列表')}</title>
      <Container sx={{ pt: { xs: 2.5, md: 6 } }}>
        <PageState
          loading={playlist.isPending}
          error={playlist.error}
          hasData={playlist.data !== undefined}
        >
          {playlist.data && <PlaylistHeader playlist={playlist.data} />}
        </PageState>
      </Container>
      {playlist.data && (
        <Container sx={{ pt: 4 }}>
          <PageState
            loading={songs.isPending}
            error={songs.error}
            hasData={songs.data !== undefined}
            empty={songs.data?.total === 0 && '暂无歌曲'}
          >
            {songs.data && <SongList songs={songs.data.items} />}
            <ListPagination
              page={page}
              totalPages={songs.data?.totalPages ?? 0}
              onChange={setPage}
            />
          </PageState>
        </Container>
      )}
      {playlist.data && (
        <Container sx={{ pt: 4 }}>
          <OwnerFooter
            owner={playlist.data.owner}
            canEdit={canEdit}
            editHref={`/mine/playlists/${playlist.data.id}`}
          />
        </Container>
      )}
    </Box>
  );
}
