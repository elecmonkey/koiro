import type { ReactNode } from 'react';
import { Box, Card, Divider, Stack, Typography } from '@mui/material';

type SectionCardProps = {
  icon: ReactNode;
  title: string;
  /** 标题右侧的按钮 */
  actions?: ReactNode;
  children: ReactNode;
};

/** 带图标、标题和操作的内容区块（移动端去卡片化，省出横向宽度避免盒中盒） */
export function SectionCard({
  icon,
  title,
  actions,
  children,
}: SectionCardProps) {
  return (
    <Card
      variant="outlined"
      sx={{
        bgcolor: { xs: 'transparent', md: 'background.paper' },
        border: { xs: 'none', md: '1px solid rgba(31, 26, 22, 0.08)' },
        overflow: 'visible',
      }}
    >
      <Box sx={{ p: { xs: 0, md: 3 } }}>
        <Stack spacing={{ xs: 1.5, md: 2 }}>
          <Stack
            direction="row"
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {icon}
              <Typography
                variant="h6"
                sx={{ fontSize: { xs: '1.05rem', md: '1.25rem' } }}
              >
                {title}
              </Typography>
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              {actions}
            </Stack>
          </Stack>
          <Divider sx={{ display: { xs: 'none', md: 'block' } }} />
          {children}
        </Stack>
      </Box>
    </Card>
  );
}
