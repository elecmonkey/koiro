import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Divider,
  IconButton,
  InputAdornment,
  LinearProgress,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AudioFileOutlinedIcon from '@mui/icons-material/AudioFileOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { clearPersistedDataKeepSession, getPersistedDataStats } from '@/query';
import { formatDate } from '@/utils/format-date';
import {
  clearAllNativeMediaCache,
  clearNativeAudioCache,
  clearNativeImageCache,
  deleteNativeAudioItem,
  formatBytes,
  getNativeCacheOverview,
  hasNativeShell,
  type CachedAudioItem,
  type NativeCacheOverview,
} from '@/utils/native-shell';
import { pageTitle } from '@/utils/page-title';

type SortBy = 'size' | 'recent';

type ClearAction =
  | { kind: 'audio' }
  | { kind: 'images' }
  | { kind: 'data' }
  | { kind: 'all' }
  | { kind: 'item'; item: CachedAudioItem };

const AUDIO_COLOR = '#2d6b5f';
const IMAGE_COLOR = '#8b5b3b';
const DATA_COLOR = '#b5aca0';

function percent(part: number, total: number): number {
  if (total <= 0 || part <= 0) return 0;
  return Math.min(100, (part / total) * 100);
}

/** Android 壳专用「缓存管理」页：音频/图片/离线数据占用可视化与精细清理 */
export default function CachePage() {
  const queryClient = useQueryClient();
  const [native, setNative] = useState<NativeCacheOverview | null>(null);
  const [dataStats, setDataStats] = useState({ count: 0, bytes: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('size');
  const [confirm, setConfirm] = useState<ClearAction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const nativeAvailable = hasNativeShell();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, dbStats] = await Promise.all([
        getNativeCacheOverview(),
        getPersistedDataStats(),
      ]);
      setNative(overview);
      setDataStats(dbStats);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const audioBytes = native?.audioBytes ?? 0;
  const audioLimit = native?.audioLimitBytes ?? 20 * 1024 * 1024 * 1024;
  const imageBytes = native?.imageBytes ?? 0;
  const imageCount = native?.imageCount ?? 0;
  const imageLimit = native?.imageLimitBytes ?? 1024 * 1024 * 1024;
  const totalBytes = audioBytes + imageBytes + dataStats.bytes;

  const filteredItems = useMemo(() => {
    const items = native?.audioItems ?? [];
    const q = keyword.trim().toLowerCase();
    const matched = q
      ? items.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.artist.toLowerCase().includes(q) ||
            item.versionName.toLowerCase().includes(q) ||
            item.versionId.toLowerCase().includes(q),
        )
      : items;
    return [...matched].sort((a, b) =>
      sortBy === 'size' ? b.bytes - a.bytes : b.lastUsedAt - a.lastUsedAt,
    );
  }, [native, keyword, sortBy]);

  const executeClear = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      switch (confirm.kind) {
        case 'audio': {
          const next = await clearNativeAudioCache();
          if (next) setNative(next);
          setToast('已清空音频缓存');
          break;
        }
        case 'images': {
          const next = await clearNativeImageCache();
          if (next) setNative(next);
          setToast('已清空图片缓存');
          break;
        }
        case 'data': {
          await clearPersistedDataKeepSession();
          queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] !== 'session',
          });
          setDataStats(await getPersistedDataStats());
          setToast('已清空离线数据缓存');
          break;
        }
        case 'all': {
          const next = await clearAllNativeMediaCache();
          if (next) setNative(next);
          await clearPersistedDataKeepSession();
          queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] !== 'session',
          });
          setDataStats(await getPersistedDataStats());
          setToast('已清空全部本地缓存');
          break;
        }
        case 'item': {
          const next = await deleteNativeAudioItem(confirm.item.versionId);
          if (next) setNative(next);
          setToast(`已移除「${confirm.item.title || '音频缓存'}」`);
          break;
        }
      }
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmText = (() => {
    if (!confirm) return { title: '', message: '' };
    switch (confirm.kind) {
      case 'audio':
        return {
          title: '清空音频缓存',
          message: `清空 ${String(native?.audioItems.length ?? 0)} 首音频（${formatBytes(audioBytes)}）？`,
        };
      case 'images':
        return {
          title: '清空图片缓存',
          message: `清空 ${String(imageCount)} 张图片（${formatBytes(imageBytes)}）？`,
        };
      case 'data':
        return {
          title: '清空离线数据',
          message: '清空离线数据？不会退出登录。',
        };
      case 'all':
        return {
          title: '清空全部缓存',
          message: `清空全部 ${formatBytes(totalBytes)} 缓存？不会退出登录。`,
        };
      case 'item':
        return {
          title: '删除单曲缓存',
          message: `删除「${confirm.item.title || confirm.item.versionId.slice(0, 8)}」（${formatBytes(confirm.item.bytes)}）？`,
        };
    }
  })();

  return (
    <Box component="main" sx={{ pb: 6 }}>
      <title>{pageTitle('缓存管理')}</title>
      <Container maxWidth="sm" sx={{ pt: 2 }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
            <CircularProgress size={28} />
          </Box>
        ) : (
          <Stack spacing={2}>
            {!nativeAvailable && (
              <Alert severity="info">非 Android 环境，仅显示浏览数据。</Alert>
            )}

            {/* 顶部总览与三色占比可视化条 */}
            <Card variant="outlined">
              <CardContent>
                <Stack spacing={2}>
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        本地缓存总占用
                      </Typography>
                      <Typography
                        variant="h4"
                        sx={{
                          fontFamily: 'var(--font-display)',
                          fontWeight: 700,
                          lineHeight: 1.2,
                          mt: 0.25,
                        }}
                      >
                        {formatBytes(totalBytes)}
                      </Typography>
                    </Box>
                    <Typography
                      variant="caption"
                      sx={{ color: 'text.secondary' }}
                    >
                      {native?.audioItems.length ?? 0} 首音频 · {imageCount}{' '}
                      张图
                    </Typography>
                  </Stack>

                  {/* 分层占比进度条 */}
                  <Box
                    sx={{
                      height: 12,
                      borderRadius: 999,
                      bgcolor: 'rgba(31, 26, 22, 0.08)',
                      overflow: 'hidden',
                      display: 'flex',
                      gap: '2px',
                    }}
                  >
                    {audioBytes > 0 && (
                      <Box
                        sx={{
                          width: `${String(percent(audioBytes, totalBytes))}%`,
                          bgcolor: AUDIO_COLOR,
                          minWidth: 4,
                          transition: 'width 240ms ease',
                        }}
                      />
                    )}
                    {imageBytes > 0 && (
                      <Box
                        sx={{
                          width: `${String(percent(imageBytes, totalBytes))}%`,
                          bgcolor: IMAGE_COLOR,
                          minWidth: 4,
                          transition: 'width 240ms ease',
                        }}
                      />
                    )}
                    {dataStats.bytes > 0 && (
                      <Box
                        sx={{
                          width: `${String(percent(dataStats.bytes, totalBytes))}%`,
                          bgcolor: DATA_COLOR,
                          minWidth: 4,
                          transition: 'width 240ms ease',
                        }}
                      />
                    )}
                  </Box>

                  {/* 图例 */}
                  <Stack
                    direction="row"
                    spacing={2}
                    useFlexGap
                    sx={{ flexWrap: 'wrap' }}
                  >
                    <LegendDot
                      color={AUDIO_COLOR}
                      label="音频"
                      value={formatBytes(audioBytes)}
                    />
                    <LegendDot
                      color={IMAGE_COLOR}
                      label="图片"
                      value={formatBytes(imageBytes)}
                    />
                    <LegendDot
                      color={DATA_COLOR}
                      label="离线数据"
                      value={formatBytes(dataStats.bytes)}
                    />
                  </Stack>
                </Stack>
              </CardContent>
            </Card>

            {/* 分类占用与独立清理 */}
            <Card variant="outlined">
              <Stack divider={<Divider />}>
                <CategoryRow
                  icon={<AudioFileOutlinedIcon sx={{ color: AUDIO_COLOR }} />}
                  title="音频缓存"
                  subtitle={`${String(native?.audioItems.length ?? 0)} 首 · ${formatBytes(audioBytes)} / ${formatBytes(audioLimit)}`}
                  progress={percent(audioBytes, audioLimit)}
                  color={AUDIO_COLOR}
                  disabled={!nativeAvailable || audioBytes === 0 || busy}
                  onClear={() => setConfirm({ kind: 'audio' })}
                />
                <CategoryRow
                  icon={<ImageOutlinedIcon sx={{ color: IMAGE_COLOR }} />}
                  title="封面与头像"
                  subtitle={`${String(imageCount)} 张 · ${formatBytes(imageBytes)} / ${formatBytes(imageLimit)}`}
                  progress={percent(imageBytes, imageLimit)}
                  color={IMAGE_COLOR}
                  disabled={!nativeAvailable || imageBytes === 0 || busy}
                  onClear={() => setConfirm({ kind: 'images' })}
                />
                <CategoryRow
                  icon={
                    <StorageOutlinedIcon sx={{ color: 'text.secondary' }} />
                  }
                  title="离线浏览数据"
                  subtitle={`${String(dataStats.count)} 条记录 · 约 ${formatBytes(dataStats.bytes)}`}
                  disabled={dataStats.count === 0 || busy}
                  onClear={() => setConfirm({ kind: 'data' })}
                />
              </Stack>
            </Card>

            {/* 已缓存音频明细管理 */}
            {nativeAvailable && (
              <Card variant="outlined">
                <CardContent>
                  <Stack spacing={1.5}>
                    <Stack
                      direction="row"
                      sx={{
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Typography variant="subtitle1">
                        已缓存音频 ({native?.audioItems.length ?? 0})
                      </Typography>
                      <Stack direction="row" spacing={0.75}>
                        <Chip
                          size="small"
                          label="按大小"
                          color={sortBy === 'size' ? 'primary' : 'default'}
                          variant={sortBy === 'size' ? 'filled' : 'outlined'}
                          onClick={() => setSortBy('size')}
                        />
                        <Chip
                          size="small"
                          label="最近播放"
                          color={sortBy === 'recent' ? 'primary' : 'default'}
                          variant={sortBy === 'recent' ? 'filled' : 'outlined'}
                          onClick={() => setSortBy('recent')}
                        />
                      </Stack>
                    </Stack>

                    {(native?.audioItems.length ?? 0) > 0 && (
                      <TextField
                        size="small"
                        fullWidth
                        placeholder="搜索歌曲或歌手"
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        slotProps={{
                          input: {
                            startAdornment: (
                              <InputAdornment position="start">
                                <SearchRoundedIcon
                                  fontSize="small"
                                  color="action"
                                />
                              </InputAdornment>
                            ),
                          },
                        }}
                      />
                    )}

                    {filteredItems.length === 0 ? (
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                          py: 3,
                          textAlign: 'center',
                        }}
                      >
                        {(native?.audioItems.length ?? 0) === 0
                          ? '暂无缓存音频'
                          : '无匹配结果'}
                      </Typography>
                    ) : (
                      <Stack divider={<Divider />}>
                        {filteredItems.map((item) => (
                          <Stack
                            key={item.versionId}
                            direction="row"
                            spacing={1}
                            sx={{ py: 1.25, alignItems: 'center' }}
                          >
                            <Box
                              component={item.songId ? Link : 'div'}
                              to={
                                item.songId
                                  ? `/songs/${item.songId}`
                                  : undefined
                              }
                              sx={{ flex: 1, minWidth: 0 }}
                            >
                              <Typography
                                variant="body2"
                                noWrap
                                sx={{ fontWeight: 600, color: 'text.primary' }}
                              >
                                {item.title ||
                                  `音频 ${item.versionId.slice(0, 8)}`}
                              </Typography>
                              <Typography
                                variant="caption"
                                noWrap
                                sx={{
                                  color: 'text.secondary',
                                  display: 'block',
                                }}
                              >
                                {[
                                  item.lastUsedAt
                                    ? formatDate(
                                        new Date(item.lastUsedAt).toISOString(),
                                      )
                                    : '',
                                  item.versionName &&
                                  item.versionName !== '主版本'
                                    ? item.versionName
                                    : '',
                                  item.artist,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Typography>
                            </Box>
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                                flexShrink: 0,
                              }}
                            >
                              {formatBytes(item.bytes)}
                            </Typography>
                            <IconButton
                              size="small"
                              color="error"
                              disabled={busy}
                              aria-label={`删除 ${item.title || item.versionId} 缓存`}
                              onClick={() => setConfirm({ kind: 'item', item })}
                            >
                              <DeleteOutlineRoundedIcon fontSize="small" />
                            </IconButton>
                          </Stack>
                        ))}
                      </Stack>
                    )}
                  </Stack>
                </CardContent>
              </Card>
            )}

            {/* 一键清空全部缓存 */}
            <Button
              variant="outlined"
              color="error"
              fullWidth
              disabled={totalBytes === 0 || busy}
              onClick={() => setConfirm({ kind: 'all' })}
              sx={{ py: 1.25 }}
            >
              清空全部缓存
            </Button>
          </Stack>
        )}
      </Container>

      <ConfirmDialog
        open={confirm !== null}
        title={confirmText.title}
        message={<Typography>{confirmText.message}</Typography>}
        confirmLabel="清空"
        pendingLabel="清理中..."
        pending={busy}
        onConfirm={() => void executeClear()}
        onClose={() => setConfirm(null)}
      />

      <Snackbar
        open={toast !== null}
        autoHideDuration={2400}
        message={toast}
        onClose={() => setToast(null)}
      />
    </Box>
  );
}

function LegendDot({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: color,
          flexShrink: 0,
        }}
      />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="caption" sx={{ fontWeight: 600 }}>
        {value}
      </Typography>
    </Stack>
  );
}

function CategoryRow({
  icon,
  title,
  subtitle,
  progress,
  color,
  disabled,
  onClear,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  progress?: number;
  color?: string;
  disabled: boolean;
  onClear: () => void;
}) {
  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1}>
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', minWidth: 0, flex: 1 }}
          >
            {icon}
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {title}
              </Typography>
              <Typography
                variant="caption"
                noWrap
                sx={{ color: 'text.secondary', display: 'block' }}
              >
                {subtitle}
              </Typography>
            </Box>
          </Stack>
          <Button
            size="small"
            variant="text"
            color="error"
            disabled={disabled}
            onClick={onClear}
            sx={{ flexShrink: 0 }}
          >
            清空
          </Button>
        </Stack>
        {progress !== undefined && (
          <LinearProgress
            variant="determinate"
            value={progress}
            sx={{
              height: 5,
              borderRadius: 999,
              bgcolor: 'rgba(31, 26, 22, 0.08)',
              '& .MuiLinearProgress-bar': {
                bgcolor: color,
                borderRadius: 999,
              },
            }}
          />
        )}
      </Stack>
    </Box>
  );
}
