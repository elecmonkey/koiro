import {
  Box,
  Button,
  Collapse,
  Container,
  Stack,
  Typography,
} from '@mui/material';
import CloudDoneRoundedIcon from '@mui/icons-material/CloudDoneRounded';
import CloudOffRoundedIcon from '@mui/icons-material/CloudOffRounded';
import { useNetworkStatus } from '@/stores/network';

/** 紧贴顶栏下方的克制网络状态横条：离线时提示正在展示缓存并提供重试，恢复后短暂提示并自动收起 */
export function NetworkBanner() {
  const { status, retrying, retry } = useNetworkStatus();
  const open = status !== 'online';
  const isOffline = status === 'offline';

  return (
    <Collapse in={open} unmountOnExit>
      <Box
        role="status"
        aria-live="polite"
        sx={{
          bgcolor: isOffline ? '#f6ecdc' : '#e6f1ed',
          borderBottom: '1px solid',
          borderColor: isOffline
            ? 'rgba(139, 91, 59, 0.22)'
            : 'rgba(45, 107, 95, 0.22)',
          color: isOffline ? '#6b4423' : 'primary.dark',
        }}
      >
        <Container sx={{ py: 0.65 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Stack
              direction="row"
              spacing={0.85}
              sx={{ alignItems: 'center', minWidth: 0 }}
            >
              {isOffline ? (
                <CloudOffRoundedIcon sx={{ fontSize: 17, flexShrink: 0 }} />
              ) : (
                <CloudDoneRoundedIcon sx={{ fontSize: 17, flexShrink: 0 }} />
              )}
              <Typography
                variant="caption"
                noWrap
                sx={{ fontWeight: 500, color: 'inherit' }}
              >
                {isOffline
                  ? '当前无法连接网络，正在显示缓存内容'
                  : '网络已恢复'}
              </Typography>
            </Stack>

            {isOffline && (
              <Button
                size="small"
                variant="text"
                disabled={retrying}
                onClick={() => void retry()}
                sx={{
                  color: 'inherit',
                  minWidth: 'auto',
                  px: 1,
                  py: 0.25,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {retrying ? '重试中...' : '重试'}
              </Button>
            )}
          </Stack>
        </Container>
      </Box>
    </Collapse>
  );
}
