import {
  Box,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import { Link } from 'react-router';
import type { SongSummary } from '@koiro/shared';
import { trackOf, usePlayer } from '@/stores/player';

type SongCardProps = {
  song: SongSummary;
  showPlayButton?: boolean;
};

/** 移动端紧凑副标题：去重列出参与人名，不展示岗位前缀 */
function staffSummary(staff: SongSummary['staff']): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const credit of staff) {
    for (const raw of credit.names) {
      const name = raw.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names.join(' · ');
}

export function SongCard({ song, showPlayButton = true }: SongCardProps) {
  const {
    play,
    pause,
    resume,
    track: currentTrack,
    isPlaying,
    isLoading,
  } = usePlayer();

  // 播放默认版本
  const track = trackOf(song);
  const coverUrl = song.coverUrl;
  const isCurrentTrack = currentTrack?.versionId === track.versionId;
  const mobileSubtitle = staffSummary(song.staff);

  const handlePlayClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCurrentTrack) {
      if (isPlaying) {
        pause();
      } else {
        resume();
      }
    } else {
      void play(track);
    }
  };

  return (
    <Card
      variant="outlined"
      sx={{
        position: 'relative',
        transition: 'border-color 0.2s',
        overflow: 'hidden',
        borderColor: isCurrentTrack ? 'primary.main' : undefined,
        '&:hover': {
          borderColor: 'primary.main',
        },
      }}
    >
      <CardActionArea
        component={Link}
        to={`/songs/${song.id}`}
        sx={{ height: { xs: 68, sm: 72 } }}
      >
        <CardContent
          sx={{
            p: 0,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            '&:last-child': { pb: 0 },
          }}
        >
          <Stack
            direction="row"
            spacing={{ xs: 1.5, sm: 2 }}
            sx={{
              alignItems: 'center',
              width: '100%',
              height: '100%',
              minWidth: 0,
              pr: showPlayButton ? { xs: 7, sm: 8 } : 2,
            }}
          >
            {/* 满高贴边封面：与卡片左侧融为一体，双端风格统一 */}
            <Box
              sx={{
                display: 'flex',
                width: { xs: 68, sm: 72 },
                height: '100%',
                flexShrink: 0,
                background: coverUrl
                  ? `url(${coverUrl}) center/cover no-repeat`
                  : 'linear-gradient(135deg, #f3efe7, #e8dfd1)',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'text.disabled',
                fontSize: { xs: 22, sm: 24 },
              }}
            >
              {!coverUrl && '♪'}
            </Box>

            {/* 歌曲信息 */}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                variant="subtitle1"
                noWrap
                sx={{
                  color: isCurrentTrack ? 'primary.main' : 'text.primary',
                  fontSize: { xs: '0.95rem', sm: '1rem' },
                  lineHeight: 1.35,
                }}
              >
                {song.title}
              </Typography>

              {/* 移动端：紧凑单行 Staff 摘要 */}
              {mobileSubtitle && (
                <Typography
                  variant="caption"
                  noWrap
                  sx={{
                    display: { xs: 'block', sm: 'none' },
                    color: 'text.secondary',
                    mt: 0.25,
                  }}
                >
                  {mobileSubtitle}
                </Typography>
              )}

              {/* 桌面端 / 平板：保留完整 Staff Chips */}
              {song.staff.length > 0 && (
                <Stack
                  direction="row"
                  spacing={0.5}
                  useFlexGap
                  sx={{
                    display: { xs: 'none', sm: 'flex' },
                    flexWrap: 'wrap',
                    mt: 0.5,
                  }}
                >
                  {song.staff.slice(0, 3).map((s, idx) => (
                    <Chip
                      key={idx}
                      label={`${s.role} · ${s.names.join('、')}`}
                      size="small"
                      variant="outlined"
                    />
                  ))}
                  {song.staff.length > 3 && (
                    <Chip
                      label={`+${String(song.staff.length - 3)}`}
                      size="small"
                      variant="outlined"
                    />
                  )}
                </Stack>
              )}
            </Box>
          </Stack>
        </CardContent>
      </CardActionArea>

      {/* 播放按钮 - 放在 CardActionArea 外部避免 button 嵌套 */}
      {showPlayButton && (
        <IconButton
          size="small"
          color="primary"
          onClick={handlePlayClick}
          disabled={isLoading && isCurrentTrack}
          aria-label={
            isCurrentTrack && isPlaying ? '暂停' : `播放 ${song.title}`
          }
          sx={{
            position: 'absolute',
            right: { xs: 12, sm: 16 },
            top: '50%',
            transform: 'translateY(-50%)',
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            width: 36,
            height: 36,
            '&:hover': { bgcolor: 'primary.dark' },
          }}
        >
          {isCurrentTrack && isPlaying ? (
            <PauseIcon fontSize="small" />
          ) : (
            <PlayArrowIcon fontSize="small" />
          )}
        </IconButton>
      )}
    </Card>
  );
}
