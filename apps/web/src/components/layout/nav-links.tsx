import { Link } from 'react-router';
import { Button, Stack } from '@mui/material';
import { hasPermission, type Permission, type User } from '@koiro/shared';

type NavLinksProps = {
  user: User | null;
};

type NavItem = {
  label: string;
  href: string;
  permission?: Permission;
};

const navItems: NavItem[] = [
  { label: '搜索', href: '/search', permission: 'view' },
  { label: 'Staff', href: '/staff', permission: 'view' },
  { label: '语种', href: '/languages', permission: 'view' },
  { label: '歌曲', href: '/songs', permission: 'view' },
  { label: '歌单', href: '/playlists', permission: 'view' },
];

/** 桌面端顶部导航链接（移动端由底部四格与顶部搜索承载） */
export function NavLinks({ user }: NavLinksProps) {
  const visibleItems = navItems.filter(
    (item) =>
      !item.permission ||
      (user !== null && hasPermission(user, item.permission)),
  );

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      {visibleItems.map((item) => (
        <Button
          key={item.href}
          component={Link}
          to={item.href}
          variant="text"
          size="small"
        >
          {item.label}
        </Button>
      ))}
    </Stack>
  );
}
