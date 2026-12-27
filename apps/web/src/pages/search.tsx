import { Link, useSearchParams } from 'react-router';
import {
  Box,
  Card,
  CardActionArea,
  Chip,
  Container,
  Stack,
  Typography,
} from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import { SearchResultCard } from '@/components/song/search-result-card';
import { SearchForm } from '@/components/song/search-form';
import { ListPagination } from '@/components/ui/list-pagination';
import { PageState } from '@/components/ui/page-state';
import { useSearch } from '@/query';
import { pageTitle } from '@/utils/page-title';

/** 关键字与页码都在 URL 里，前进后退、分享链接都能还原 */
export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(Number(params.get('page')) || 1, 1);
  const { data, isPending, isFetching, error } = useSearch({ q, page });

  return (
    <Box component="main" sx={{ pb: { xs: 4, md: 8 } }}>
      <title>{pageTitle('搜索')}</title>
      <Container sx={{ pt: { xs: 2, md: 6 } }}>
        <Stack spacing={{ xs: 2, md: 3 }}>
          <Typography
            variant="h4"
            sx={{ display: { xs: 'none', md: 'block' } }}
          >
            搜索
          </Typography>
          <SearchForm
            key={q}
            initial={q}
            searching={isFetching}
            onSearch={(next) => setParams(next ? { q: next } : {})}
          />
        </Stack>
      </Container>

      {q ? (
        <Container sx={{ pt: { xs: 2.5, md: 4 } }}>
          <Card variant="outlined">
            <Box sx={{ p: { xs: 2, md: 3 } }}>
              <Stack spacing={3}>
                <Stack
                  direction="row"
                  spacing={1.5}
                  useFlexGap
                  sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <Typography variant="h6">搜索结果</Typography>
                  {data && (
                    <Chip
                      size="small"
                      label={`"${q}" · ${String(data.total)} 条结果`}
                      color="primary"
                      variant="outlined"
                    />
                  )}
                </Stack>
                <PageState
                  loading={isPending}
                  error={error}
                  hasData={data !== undefined}
                  empty={data?.total === 0 && '未找到匹配的结果'}
                >
                  <Stack spacing={2}>
                    {data?.items.map((hit) => (
                      <SearchResultCard key={hit.song.id} hit={hit} />
                    ))}
                  </Stack>
                  <ListPagination
                    page={page}
                    totalPages={data?.totalPages ?? 0}
                    onChange={(next) => setParams({ q, page: String(next) })}
                  />
                </PageState>
              </Stack>
            </Box>
          </Card>
        </Container>
      ) : (
        <Container sx={{ pt: { xs: 2.5, md: 4 } }}>
          <Stack spacing={1.5}>
            <Typography
              variant="subtitle2"
              sx={{ color: 'text.secondary', px: 0.5 }}
            >
              探索曲库
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
                gap: 1.5,
              }}
            >
              <Card variant="outlined">
                <CardActionArea component={Link} to="/staff">
                  <Stack
                    direction="row"
                    spacing={1.5}
                    sx={{ p: 2, alignItems: 'center' }}
                  >
                    <PeopleOutlineRoundedIcon color="primary" />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="subtitle2">Staff 云</Typography>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        按歌手、词曲与幕后创作者浏览
                      </Typography>
                    </Box>
                    <ChevronRightRoundedIcon sx={{ color: 'text.secondary' }} />
                  </Stack>
                </CardActionArea>
              </Card>
              <Card variant="outlined">
                <CardActionArea component={Link} to="/languages">
                  <Stack
                    direction="row"
                    spacing={1.5}
                    sx={{ p: 2, alignItems: 'center' }}
                  >
                    <TranslateRoundedIcon color="primary" />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="subtitle2">语种云</Typography>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        按歌词语种筛选歌曲
                      </Typography>
                    </Box>
                    <ChevronRightRoundedIcon sx={{ color: 'text.secondary' }} />
                  </Stack>
                </CardActionArea>
              </Card>
            </Box>
          </Stack>
        </Container>
      )}
    </Box>
  );
}
