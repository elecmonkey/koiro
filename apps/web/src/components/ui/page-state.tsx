import type { ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import CloudOffRoundedIcon from '@mui/icons-material/CloudOffRounded';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, isNetworkError } from '@/http';

type PageStateProps = {
  /** 第一次加载中（已有数据时的后台刷新不算） */
  loading: boolean;
  error: unknown;
  /** 是否已有可展示的数据（来自缓存或上一次加载）；有数据时网络刷新失败不抹掉画面 */
  hasData?: boolean;
  /** 无数据错误态的重试回调；不传时默认重试当前页活跃查询 */
  onRetry?: () => void;
  /** 加载完成但没有内容时显示的说明 */
  empty?: ReactNode;
  children: ReactNode;
};

/**
 * 一块数据区域的加载、错误、空状态：
 * - 有本地缓存数据时，网络刷新失败继续保留内容，由顶部 NetworkBanner 提示
 * - 无本地缓存时，显示温和的离线/错误占位与重试按钮
 */
export function PageState({
  loading,
  error,
  hasData = false,
  onRetry,
  empty,
  children,
}: PageStateProps) {
  const queryClient = useQueryClient();

  if (loading && !hasData) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  const isNotFound = error instanceof ApiError && error.status === 404;

  if (error && (!hasData || isNotFound)) {
    const retry =
      onRetry ?? (() => void queryClient.refetchQueries({ type: 'active' }));

    if (isNetworkError(error)) {
      return (
        <Card variant="outlined">
          <Stack
            spacing={1.5}
            sx={{ py: 5, px: 3, alignItems: 'center', textAlign: 'center' }}
          >
            <CloudOffRoundedIcon
              sx={{ fontSize: 36, color: 'text.secondary', opacity: 0.7 }}
            />
            <Typography variant="subtitle1">当前无法连接网络</Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              此处暂无本地缓存，联网后点击重试即可加载
            </Typography>
            <Button variant="outlined" size="small" onClick={retry}>
              重试
            </Button>
          </Stack>
        </Card>
      );
    }

    return (
      <Alert
        severity="error"
        action={
          !isNotFound && (
            <Button color="inherit" size="small" onClick={retry}>
              重试
            </Button>
          )
        }
      >
        {errorMessage(error)}
      </Alert>
    );
  }

  if (empty) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary', py: 4 }}>
        {empty}
      </Typography>
    );
  }
  return children;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) return '内容不存在';
  if (isNetworkError(error)) return '当前无法连接网络';
  return error instanceof Error ? error.message : '加载失败';
}
