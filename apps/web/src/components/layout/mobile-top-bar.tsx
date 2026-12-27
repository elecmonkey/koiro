import { Link, useLocation } from 'react-router';
import {
  AppBar,
  Box,
  IconButton,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { useMobileHeaderValue } from '@/stores/mobile-header';
import { useSmartBack } from '@/utils/mobile-navigation';
import { HomeLink } from './home-link';
import { getMobileRouteMeta } from './mobile-routes';

/** 移动端紧凑顶栏（仅 < md 显示）：一级页统一左侧「こ」图标 + 标题，二级页带返回键 */
export function MobileTopBar() {
  const { pathname } = useLocation();
  const meta = getMobileRouteMeta(pathname);
  const override = useMobileHeaderValue();
  const goBack = useSmartBack(meta.backFallback);
  const displayTitle = override.title ?? meta.title;
  const isHome = pathname === '/';

  return (
    <AppBar
      className="koiro-mobile-topbar"
      position="sticky"
      elevation={0}
      color="transparent"
      sx={{
        display: { xs: 'block', md: 'none' },
        bgcolor: 'rgba(246, 243, 239, 0.92)',
        backdropFilter: 'blur(12px)',
        borderBottom: '1px solid rgba(31, 26, 22, 0.08)',
        pt: 'env(safe-area-inset-top)',
      }}
    >
      <Toolbar
        sx={{
          minHeight: 52,
          px: 1.5,
          gap: 1,
          justifyContent: 'space-between',
        }}
      >
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ alignItems: 'center', minWidth: 0, flex: 1 }}
        >
          {isHome ? (
            <Box sx={{ pl: 0.5 }}>
              <HomeLink />
            </Box>
          ) : meta.isPrimaryTab ? (
            <Stack
              direction="row"
              spacing={1}
              sx={{ pl: 0.5, alignItems: 'center', minWidth: 0 }}
            >
              <Box
                component="img"
                src="/icon.svg"
                alt="Koiro logo"
                sx={{ width: 32, height: 32, flexShrink: 0 }}
              />
              <Typography
                component="h1"
                noWrap
                sx={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 700,
                  fontSize: 20,
                  lineHeight: 1,
                  color: 'text.primary',
                  letterSpacing: '-0.01em',
                }}
              >
                {displayTitle}
              </Typography>
            </Stack>
          ) : (
            <>
              <IconButton
                edge="start"
                onClick={goBack}
                aria-label="返回"
                sx={{ color: 'text.primary' }}
              >
                <ArrowBackRoundedIcon />
              </IconButton>
              <Typography
                component="h1"
                noWrap
                sx={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 600,
                  fontSize: 18,
                  color: 'text.primary',
                }}
              >
                {displayTitle}
              </Typography>
            </>
          )}
        </Stack>

        <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center' }}>
          {override.action}
          {meta.showSearch && (
            <IconButton
              component={Link}
              to="/search"
              aria-label="搜索"
              sx={{ color: 'text.primary' }}
            >
              <SearchRoundedIcon />
            </IconButton>
          )}
        </Stack>
      </Toolbar>
    </AppBar>
  );
}
