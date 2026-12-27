import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import {
  attachQueryPersistence,
  createQueryClient,
  hydrateQueryCache,
} from './query';
import { router } from './router';
import { theme } from './theme';
import './fonts';
import './globals.css';

async function bootstrap() {
  const queryClient = createQueryClient();
  await hydrateQueryCache(queryClient);
  attachQueryPersistence(queryClient);

  const rootEl = document.getElementById('root');
  if (rootEl) {
    createRoot(rootEl).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={theme}>
            <CssBaseline />
            <RouterProvider router={router} />
          </ThemeProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  }
}

void bootstrap();
