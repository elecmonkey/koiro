import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Box, ButtonBase, Typography } from '@mui/material';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import MusicNoteOutlinedIcon from '@mui/icons-material/MusicNoteOutlined';
import MusicNoteRoundedIcon from '@mui/icons-material/MusicNoteRounded';
import QueueMusicOutlinedIcon from '@mui/icons-material/QueueMusicOutlined';
import QueueMusicRoundedIcon from '@mui/icons-material/QueueMusicRounded';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import PersonRoundedIcon from '@mui/icons-material/PersonRounded';
import { useTabClick } from '@/utils/mobile-navigation';
import {
  BOTTOM_NAV_HEIGHT,
  getActiveTab,
  isBottomNavVisible,
  type BottomTabKey,
} from './mobile-routes';

interface NavTabItem {
  key: BottomTabKey;
  label: string;
  to: string;
  icon: ReactNode;
  activeIcon: ReactNode;
}

const TABS: readonly NavTabItem[] = [
  {
    key: 'home',
    label: '首页',
    to: '/',
    icon: <HomeOutlinedIcon sx={{ fontSize: 22 }} />,
    activeIcon: <HomeRoundedIcon sx={{ fontSize: 22 }} />,
  },
  {
    key: 'songs',
    label: '歌曲',
    to: '/songs',
    icon: <MusicNoteOutlinedIcon sx={{ fontSize: 22 }} />,
    activeIcon: <MusicNoteRoundedIcon sx={{ fontSize: 22 }} />,
  },
  {
    key: 'playlists',
    label: '歌单',
    to: '/playlists',
    icon: <QueueMusicOutlinedIcon sx={{ fontSize: 22 }} />,
    activeIcon: <QueueMusicRoundedIcon sx={{ fontSize: 22 }} />,
  },
  {
    key: 'me',
    label: '我的',
    to: '/me',
    icon: <PersonOutlineRoundedIcon sx={{ fontSize: 22 }} />,
    activeIcon: <PersonRoundedIcon sx={{ fontSize: 22 }} />,
  },
];

/** 移动端底部四格导航（Material 3 胶囊激活态，仅 < md 显示） */
export function BottomNav() {
  const { pathname } = useLocation();
  const handleTabClick = useTabClick();

  if (!isBottomNavVisible(pathname)) return null;

  const activeKey = getActiveTab(pathname);

  return (
    <Box
      component="nav"
      className="koiro-bottom-nav"
      aria-label="底部导航"
      sx={{
        display: { xs: 'grid', md: 'none' },
        gridTemplateColumns: 'repeat(4, 1fr)',
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1200,
        height: `calc(${String(BOTTOM_NAV_HEIGHT)}px + env(safe-area-inset-bottom))`,
        pb: 'env(safe-area-inset-bottom)',
        bgcolor: 'rgba(253, 250, 246, 0.94)',
        backdropFilter: 'blur(14px)',
        borderTop: '1px solid rgba(31, 26, 22, 0.08)',
      }}
    >
      {TABS.map((tab) => {
        const active = activeKey === tab.key;
        return (
          <ButtonBase
            key={tab.key}
            component={Link}
            to={tab.to}
            onClick={(event) => handleTabClick(event, tab.to)}
            aria-current={active ? 'page' : undefined}
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.25,
              borderTop: '2px solid',
              borderColor: active ? 'primary.main' : 'transparent',
              mt: '-1px',
              color: active ? 'primary.main' : 'text.secondary',
              opacity: active ? 1 : 0.78,
              transition:
                'color 150ms ease, border-color 150ms ease, opacity 150ms ease',
            }}
          >
            {active ? tab.activeIcon : tab.icon}
            <Typography
              variant="caption"
              sx={{
                fontSize: 11,
                lineHeight: 1.2,
                fontWeight: active ? 600 : 500,
                color: 'inherit',
              }}
            >
              {tab.label}
            </Typography>
          </ButtonBase>
        );
      })}
    </Box>
  );
}
