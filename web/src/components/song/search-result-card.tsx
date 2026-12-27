import {
  Box,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Stack,
  Typography,
} from '@mui/material';
import { Link } from 'react-router';
import type { MatchField, SearchHit, TextSegment } from '@koiro/shared';

type SearchResultCardProps = {
  hit: SearchHit;
};

const matchLabels: Record<MatchField, string> = {
  title: '标题',
  staff: 'Staff',
  lyrics: '歌词',
};

/** 显示的 staff 条数，多出的折叠为「+N」 */
const STAFF_SHOWN = 3;

function HighlightText({ parts }: { parts: readonly TextSegment[] }) {
  return (
    <>
      {parts.map((part, idx) =>
        part.highlight ? (
          <Box
            key={idx}
            component="span"
            sx={{
              bgcolor: 'warning.light',
              color: 'text.primary',
              borderRadius: 0.5,
              px: 0.2,
            }}
          >
            {part.text}
          </Box>
        ) : (
          <Box key={idx} component="span">
            {part.text}
          </Box>
        ),
      )}
    </>
  );
}

export function SearchResultCard({ hit }: SearchResultCardProps) {
  const { song } = hit;

  return (
    <Card
      variant="outlined"
      sx={{
        position: 'relative',
        transition: 'border-color 0.2s',
        overflow: 'hidden',
        '&:hover': {
          borderColor: 'primary.main',
        },
      }}
    >
      <CardActionArea
        component={Link}
        to={`/songs/${song.id}`}
        sx={{
          minHeight: { xs: 76, sm: 92 },
          display: 'flex',
          alignItems: 'stretch',
        }}
      >
        <CardContent
          sx={{
            p: 0,
            width: '100%',
            display: 'flex',
            alignItems: 'stretch',
            '&:last-child': { pb: 0 },
          }}
        >
          <Stack
            direction="row"
            spacing={{ xs: 1.5, sm: 2 }}
            sx={{
              alignItems: 'stretch',
              width: '100%',
              minWidth: 0,
            }}
          >
            {/* 满高贴边封面：与 SongCard 双端风格统一 */}
            <Box
              sx={{
                display: 'flex',
                width: { xs: 76, sm: 92 },
                flexShrink: 0,
                background: song.coverUrl
                  ? `url(${song.coverUrl}) center/cover no-repeat`
                  : 'linear-gradient(135deg, #f3efe7, #e8dfd1)',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'text.disabled',
                fontSize: { xs: 22, sm: 24 },
              }}
            >
              {!song.coverUrl && '♪'}
            </Box>

            <Box
              sx={{
                flex: 1,
                minWidth: 0,
                py: { xs: 1.25, sm: 1.5 },
                pr: { xs: 1.5, sm: 2 },
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
              }}
            >
              <Stack spacing={0.5}>
                <Stack
                  direction="row"
                  spacing={0.75}
                  useFlexGap
                  sx={{
                    alignItems: 'center',
                    flexWrap: 'wrap',
                  }}
                >
                  <Typography
                    variant="subtitle1"
                    noWrap
                    sx={{
                      fontWeight: 600,
                      fontSize: { xs: '0.95rem', sm: '1rem' },
                      color: 'text.primary',
                      maxWidth: '100%',
                    }}
                  >
                    <HighlightText parts={hit.title} />
                  </Typography>
                  {hit.matched.map((type) => (
                    <Chip
                      key={type}
                      size="small"
                      label={matchLabels[type]}
                      color={
                        type === 'title'
                          ? 'primary'
                          : type === 'staff'
                            ? 'secondary'
                            : 'default'
                      }
                      variant="outlined"
                      sx={{ height: 20, fontSize: 11 }}
                    />
                  ))}
                </Stack>

                {hit.lyricsExcerpt && (
                  <Typography
                    variant="body2"
                    noWrap
                    sx={{
                      color: 'text.secondary',
                      fontSize: { xs: '0.8rem', sm: '0.875rem' },
                    }}
                  >
                    <HighlightText parts={hit.lyricsExcerpt} />
                  </Typography>
                )}

                {hit.staff.length > 0 && (
                  <Stack
                    direction="row"
                    spacing={0.5}
                    useFlexGap
                    sx={{ flexWrap: 'wrap' }}
                  >
                    {hit.staff.slice(0, STAFF_SHOWN).map((credit, idx) => (
                      <Chip
                        key={idx}
                        label={
                          <Box component="span">
                            {credit.role} ·{' '}
                            {credit.names.map((name, nameIdx) => (
                              <Box component="span" key={nameIdx}>
                                {nameIdx > 0 && '、'}
                                <HighlightText parts={name} />
                              </Box>
                            ))}
                          </Box>
                        }
                        size="small"
                        variant="outlined"
                        sx={{
                          height: { xs: 22, sm: 24 },
                          fontSize: { xs: 11, sm: 12 },
                        }}
                      />
                    ))}
                    {hit.staff.length > STAFF_SHOWN && (
                      <Chip
                        label={`+${String(hit.staff.length - STAFF_SHOWN)}`}
                        size="small"
                        variant="outlined"
                        sx={{
                          height: { xs: 22, sm: 24 },
                          fontSize: { xs: 11, sm: 12 },
                        }}
                      />
                    )}
                  </Stack>
                )}
              </Stack>
            </Box>
          </Stack>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}
