import { AppBar, Container, Stack, Toolbar } from '@mui/material';
import { useCurrentUser } from '@/query';
import { NavLinks } from './nav-links';
import { NavUserMenu } from './nav-user-menu';
import { HomeLink } from './home-link';

/** 桌面端顶部导航栏（>= md 显示） */
export function Navbar() {
  const user = useCurrentUser();

  return (
    <AppBar
      position="sticky"
      elevation={0}
      color="transparent"
      sx={{
        display: { xs: 'none', md: 'block' },
        borderBottom: '1px solid rgba(31, 26, 22, 0.08)',
        backdropFilter: 'blur(10px)',
      }}
    >
      <Toolbar disableGutters>
        <Container
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            py: 1.5,
          }}
        >
          <HomeLink />
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <NavLinks user={user} />
            <NavUserMenu user={user} />
          </Stack>
        </Container>
      </Toolbar>
    </AppBar>
  );
}
