import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Dashboard root is missing');

createRoot(root).render(
  <BrowserRouter>
    <QueryClientProvider client={new QueryClient()}>
      <MotionConfig reducedMotion="user"><App /></MotionConfig>
    </QueryClientProvider>
  </BrowserRouter>,
);
