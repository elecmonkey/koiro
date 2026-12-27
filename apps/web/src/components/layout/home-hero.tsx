import { useState } from 'react';
import {
  Box,
  Chip,
  Container,
  InputAdornment,
  Stack,
  TextField,
} from '@mui/material';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import SearchIcon from '@mui/icons-material/Search';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import { Link, useNavigate } from 'react-router';

/** 首页顶部：站名「声の色」与搜索框 */
export function HomeHero() {
  const navigate = useNavigate();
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
        <Stack
          direction="row"
          spacing={1.25}
          sx={{
            display: { xs: 'flex', md: 'none' },
            justifyContent: 'center',
          }}
        >
          <Chip
            component={Link}
            to="/staff"
            clickable
            variant="outlined"
            icon={<PeopleOutlineRoundedIcon sx={{ fontSize: 18 }} />}
            label="Staff 云"
            sx={{ bgcolor: 'background.paper', px: 0.5 }}
          />
          <Chip
            component={Link}
            to="/languages"
            clickable
            variant="outlined"
            icon={<TranslateRoundedIcon sx={{ fontSize: 18 }} />}
            label="语种云"
            sx={{ bgcolor: 'background.paper', px: 0.5 }}
          />
        </Stack>
      </Stack>
    </Container>
  );
}
