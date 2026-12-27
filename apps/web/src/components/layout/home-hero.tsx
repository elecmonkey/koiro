import { useState } from 'react';
import {
  Box,
  ButtonBase,
  Container,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import SearchIcon from '@mui/icons-material/Search';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import { Link, useNavigate } from 'react-router';
import { useLanguages, useStaff } from '@/query';
import { useIsDesktop } from '@/utils/use-is-desktop';

function MobileExploreLinks() {
  const { data: staff } = useStaff();
  const { data: languages } = useLanguages();

  const itemSx = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.65,
    px: 1.25,
    py: 0.5,
    borderRadius: 1.5,
    color: 'text.secondary',
    transition: 'color 150ms ease',
    '&:hover, &:active': { color: 'primary.main' },
  } as const;

  return (
    <Stack
      direction="row"
      spacing={0.5}
      sx={{ alignItems: 'center', justifyContent: 'center', pt: 0.25 }}
    >
      <ButtonBase component={Link} to="/staff" sx={itemSx}>
        <PeopleOutlineRoundedIcon sx={{ fontSize: 16, opacity: 0.85 }} />
        <Typography variant="body2" sx={{ fontWeight: 500, color: 'inherit' }}>
          Staff 云
        </Typography>
        {staff && staff.length > 0 && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.disabled',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
            }}
          >
            {staff.length}
          </Typography>
        )}
      </ButtonBase>

      <Typography
        aria-hidden="true"
        variant="caption"
        sx={{ color: 'divider', userSelect: 'none', px: 0.25 }}
      >
        /
      </Typography>

      <ButtonBase component={Link} to="/languages" sx={itemSx}>
        <TranslateRoundedIcon sx={{ fontSize: 16, opacity: 0.85 }} />
        <Typography variant="body2" sx={{ fontWeight: 500, color: 'inherit' }}>
          语种云
        </Typography>
        {languages && languages.length > 0 && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.disabled',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
            }}
          >
            {languages.length}
          </Typography>
        )}
      </ButtonBase>
    </Stack>
  );
}

/** 首页顶部：站名「声の色」与搜索框 */
export function HomeHero() {
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const [inputValue, setInputValue] = useState('');

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const q = inputValue.trim();
    if (e.key === 'Enter' && q)
      void navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <Container
      maxWidth="sm"
      sx={{ pt: { xs: 3, md: 8 }, pb: { xs: 2.5, md: 6 } }}
    >
      <Stack spacing={{ xs: 2.5, md: 4 }} sx={{ alignItems: 'center' }}>
        {/* 标题：「声の色」with ruby annotations */}
        <Box
          component="h1"
          sx={{
            fontSize: { xs: 48, sm: 60, md: 72 },
            fontWeight: 700,
            letterSpacing: '0.05em',
            color: 'text.primary',
            m: 0,
            textAlign: 'center',
            fontFamily:
              'var(--font-jp-display), "Noto Serif SC", Georgia, "Times New Roman", serif',
            display: 'flex',
            alignItems: 'flex-end', // 底部对齐
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        >
          <Box component="span" sx={{ lineHeight: 1 }}>
            「
          </Box>
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              transform: 'translateY(4px)', // 声往下移
            }}
          >
            <Box
              component="span"
              sx={{
                fontSize: '0.4em',
                fontWeight: 900,
                color: 'text.secondary',
                letterSpacing: '0.1em',
                mb: -2.2, // 假名离汉字更近
              }}
            >
              こえ
            </Box>
            <Box component="span">声</Box>
          </Box>
          <Box
            component="span"
            sx={{ mx: 0.2, lineHeight: 1, transform: 'translateY(-10px)' }}
          >
            の
          </Box>
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              transform: 'translateY(4px)', // 色往下移
            }}
          >
            <Box
              component="span"
              sx={{
                fontSize: '0.4em',
                fontWeight: 900,
                color: 'text.secondary',
                letterSpacing: '0.1em',
                mb: -2.2, // 假名离汉字更近
              }}
            >
              いろ
            </Box>
            <Box component="span">色</Box>
          </Box>
          <Box component="span" sx={{ lineHeight: 1 }}>
            」
          </Box>
        </Box>

        <TextField
          id="home-search"
          fullWidth
          placeholder="搜索歌曲、Staff 或歌词..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon color="action" />
                </InputAdornment>
              ),
              sx: {
                borderRadius: 6,
                bgcolor: 'background.paper',
                fontSize: 18,
                py: 0.5,
                '&:hover': {
                  boxShadow: 1,
                },
                '&.Mui-focused': {
                  boxShadow: 2,
                },
              },
            },
          }}
          sx={{
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: 'divider',
            },
          }}
        />

        {/* 移动端快捷探索入口（桌面端由顶部导航直达） */}
        {!isDesktop && <MobileExploreLinks />}
      </Stack>
    </Container>
  );
}
