import {
  Box,
  Card,
  Container,
  Divider,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import GitHubIcon from '@mui/icons-material/GitHub';
import LanguageRoundedIcon from '@mui/icons-material/LanguageRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { pageTitle } from '@/utils/page-title';

/** 「关于 Koiro」内页：承载移动端隐藏后的版权与项目链接 */
export default function AboutPage() {
  return (
    <Box component="main" sx={{ pb: 6 }}>
      <title>{pageTitle('关于 Koiro')}</title>
      <Container maxWidth="sm" sx={{ pt: { xs: 4, md: 8 } }}>
        <Stack spacing={3} sx={{ alignItems: 'center' }}>
          {/* 品牌标识 */}
          <Stack spacing={1.5} sx={{ alignItems: 'center', py: 2 }}>
            <Box
              component="img"
              src="/icon.svg"
              alt="Koiro logo"
              sx={{
                width: 80,
                height: 80,
                filter: 'drop-shadow(0 6px 16px rgba(31, 26, 22, 0.1))',
              }}
            />
            <Typography
              variant="h4"
              sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}
            >
              Koiro
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              「声の色」个人音乐库
            </Typography>
          </Stack>

          {/* 项目信息与链接 */}
          <Card variant="outlined" sx={{ width: '100%' }}>
            <List disablePadding>
              <ListItemButton
                component="a"
                href="https://www.elecmonkey.com"
                target="_blank"
                rel="noopener noreferrer"
                sx={{ py: 1.5 }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: 'text.secondary' }}>
                  <LanguageRoundedIcon />
                </ListItemIcon>
                <ListItemText
                  primary="作者主页"
                  secondary="Elecmonkey · elecmonkey.com"
                />
                <OpenInNewRoundedIcon
                  sx={{ fontSize: 18, color: 'text.secondary' }}
                />
              </ListItemButton>
              <Divider component="li" />
              <ListItemButton
                component="a"
                href="https://github.com/elecmonkey/koiro"
                target="_blank"
                rel="noopener noreferrer"
                sx={{ py: 1.5 }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: 'text.secondary' }}>
                  <GitHubIcon />
                </ListItemIcon>
                <ListItemText
                  primary="开源仓库"
                  secondary="github.com/elecmonkey/koiro"
                />
                <OpenInNewRoundedIcon
                  sx={{ fontSize: 18, color: 'text.secondary' }}
                />
              </ListItemButton>
            </List>
          </Card>

          <Typography
            variant="caption"
            sx={{ color: 'text.secondary', pt: 1, textAlign: 'center' }}
          >
            Koiro · Made with ❤️ by Elecmonkey
          </Typography>
        </Stack>
      </Container>
    </Box>
  );
}
