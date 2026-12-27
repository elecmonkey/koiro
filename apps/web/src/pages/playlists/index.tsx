import { useMemo, useState } from 'react';
import { hasPermission } from '@koiro/shared';
import { Box, Button, Container, IconButton } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { CreatePlaylistDialog } from '@/components/playlist/create-playlist-dialog';
import { PlaylistCard } from '@/components/playlist/playlist-card';
import { ListPagination } from '@/components/ui/list-pagination';
import { PageHeader } from '@/components/ui/page-header';
import { PageState } from '@/components/ui/page-state';
import { useCurrentUser, usePlaylists } from '@/query';
import { useMobileHeader } from '@/stores/mobile-header';
import { pageTitle } from '@/utils/page-title';

export default function PlaylistsPage() {
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const user = useCurrentUser();
  const canUpload = user !== null && hasPermission(user, 'upload');
  const { data, isPending, error } = usePlaylists({ page });

  const mobileAction = useMemo(
    () =>
      canUpload ? (
        <IconButton
          onClick={() => setCreateOpen(true)}
          aria-label="新建播放列表"
          sx={{ color: 'primary.main' }}
        >
          <AddRoundedIcon />
        </IconButton>
      ) : undefined,
    [canUpload],
  );
  useMobileHeader({ action: mobileAction });

  return (
    <Box component="main" sx={{ pb: { xs: 4, md: 8 } }}>
      <title>{pageTitle('播放列表')}</title>
      <PageHeader
        title="播放列表"
        action={
          canUpload && (
            <Button
              variant="contained"
              size="small"
              onClick={() => setCreateOpen(true)}
            >
              新建
            </Button>
          )
        }
      />
      <Container sx={{ pt: { xs: 2, md: 4 } }}>
        <PageState
          loading={isPending}
          error={error}
          hasData={data !== undefined}
          empty={data?.total === 0 && '暂无播放列表'}
        >
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: 'repeat(2, 1fr)',
                sm: 'repeat(3, 1fr)',
                md: 'repeat(4, 1fr)',
                lg: 'repeat(5, 1fr)',
              },
              gap: { xs: 1.5, md: 2 },
            }}
          >
            {data?.items.map((playlist) => (
              <PlaylistCard
                key={playlist.id}
                playlist={playlist}
                showSongCount
              />
            ))}
          </Box>
          <ListPagination
            page={page}
            totalPages={data?.totalPages ?? 0}
            onChange={setPage}
          />
        </PageState>
      </Container>
      {createOpen && (
        <CreatePlaylistDialog onClose={() => setCreateOpen(false)} />
      )}
    </Box>
  );
}
