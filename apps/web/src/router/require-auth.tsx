import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import {
  Box,
  Button,
  Card,
  CircularProgress,
  Container,
  Stack,
  Typography,
} from '@mui/material';
import CloudOffRoundedIcon from '@mui/icons-material/CloudOffRounded';
import { hasPermission, type Permission } from '@koiro/shared';
import { isNetworkError } from '@/http';
import { useSession } from '@/query';

type RequireAuthProps = {
  children: ReactNode;
  /** 所需权限；不填则只要求登录 */
  permission?: Permission;
  /** 全局开启匿名访问时，该页面是否允许未登录浏览 */
  allowAnonymous?: boolean;
};

/**
 * 前端路由守卫，只决定跳转（真正的权限校验在后端）：
 * - 有缓存会话时即使断网刷新失败也放行，支持离线浏览缓存内容
 * - 仅全新打开且断网无任何本地会话时，显示温和离线重试页，不误踢回登录页
 * - 未登录 → /login，权限为 0 或不足 → /denied
 */
export default function RequireAuth({
  children,
  permission,
  allowAnonymous = false,
}: RequireAuthProps) {
  const session = useSession();
  const location = useLocation();

  // 尚无本地缓存会话且正在拉取
  if (session.data === undefined) {
    if (session.isPending) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 12 }}>
          <CircularProgress size={28} />
        </Box>
      );
    }

    if (session.error && isNetworkError(session.error)) {
      return (
        <Container maxWidth="sm" sx={{ py: 8 }}>
          <Card variant="outlined">
            <Stack
              spacing={1.5}
              sx={{ py: 5, px: 3, alignItems: 'center', textAlign: 'center' }}
            >
              <CloudOffRoundedIcon
                sx={{ fontSize: 40, color: 'text.secondary', opacity: 0.7 }}
              />
              <Typography variant="h6">无法连接到服务器</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                请检查网络连接后重试
              </Typography>
              <Button
                variant="contained"
                size="small"
                disabled={session.isFetching}
                onClick={() => void session.refetch()}
              >
                {session.isFetching ? '重试中...' : '重试'}
              </Button>
            </Stack>
          </Card>
        </Container>
      );
    }
  }

  const user = session.data?.user ?? null;
  if (!user) {
    if (session.data?.allowAnonymous && allowAnonymous) {
      return children;
    }
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (
    user.permissions.length === 0 ||
    (permission && !hasPermission(user, permission))
  ) {
    return <Navigate to="/denied" replace />;
  }

  return children;
}
