import type { ReactNode } from 'react';
import { Box, Container, Stack, Typography } from '@mui/material';

/** 页面顶部的标题与说明（移动端标题与主操作由顶部 AppBar 承载，避免双标题浪费首屏） */
export function PageHeader({
  title,
  subtitle,
  action,
  children,
}: {
  title: ReactNode;
  /** 标题下方的小字，如数量 */
  subtitle?: ReactNode;
  /** 和标题同一行，贴右边，如「上传」「新建」按钮（桌面端展示） */
  action?: ReactNode;
  /** 标题下方的其他内容 */
  children?: ReactNode;
}) {
  const hasSecondaryContent = Boolean(subtitle || children);

  return (
    <Container
      sx={{
        pt: { xs: hasSecondaryContent ? 2 : 0, md: 6 },
        display: { xs: hasSecondaryContent ? 'block' : 'none', md: 'block' },
      }}
    >
      <Stack spacing={1}>
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>
          {action ? (
            <Stack
              direction="row"
              spacing={2}
              sx={{ alignItems: 'center', justifyContent: 'space-between' }}
            >
              <Typography variant="h4">{title}</Typography>
              {action}
            </Stack>
          ) : (
            <Typography variant="h4">{title}</Typography>
          )}
        </Box>
        {subtitle && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {subtitle}
          </Typography>
        )}
        {children}
      </Stack>
    </Container>
  );
}
