import type { Playlist } from '@koiro/shared';
import { Box, Stack, Typography } from '@mui/material';

/** 歌单详情顶部：封面、名称、简介与歌曲数 */
export function PlaylistHeader({ playlist }: { playlist: Playlist }) {
  return (
    <Stack
      direction="row"
      spacing={{ xs: 2, sm: 3 }}
      sx={{
        alignItems: { xs: 'center', sm: 'flex-end' },
      }}
    >
      <Box
        component="img"
        src={playlist.coverUrl}
        alt={playlist.name}
        sx={{
          width: { xs: 104, sm: 200 },
          height: { xs: 104, sm: 200 },
          flexShrink: 0,
          objectFit: 'cover',
          borderRadius: 1.5,
          boxShadow: 2,
        }}
      />
      <Stack spacing={{ xs: 0.5, sm: 1 }} sx={{ pb: { sm: 1 }, minWidth: 0 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          播放列表
        </Typography>
        <Typography
          variant="h4"
          sx={{
            fontSize: { xs: '1.35rem', sm: '2.125rem' },
            lineHeight: 1.25,
            wordBreak: 'break-word',
          }}
        >
          {playlist.name}
        </Typography>
        {playlist.description && (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              display: '-webkit-box',
              WebkitLineClamp: { xs: 3, sm: 'unset' },
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {playlist.description}
          </Typography>
        )}
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {playlist.songCount} 首歌曲
        </Typography>
      </Stack>
    </Stack>
  );
}
