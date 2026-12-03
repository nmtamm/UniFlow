import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { sprintDemo } from './scripts/sprintDemo';

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'sprint-demo' && sprintDemo()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: mode === 'prototype' ? { assetsInlineLimit: () => true } : undefined,
  define:
    mode === 'sprint-demo' || mode === 'prototype'
      ? {
          'import.meta.env.VITE_API_BASE_URL': JSON.stringify(mode === 'prototype' ? '' : '/api'),
          'import.meta.env.VITE_TASK_BOARD_API': JSON.stringify('contract'),
          ...(mode === 'prototype'
            ? {
                'import.meta.env.VITE_ROUTER_MODE': JSON.stringify('hash'),
                'import.meta.env.VITE_SUMMARY_API': JSON.stringify('false'),
                // The standalone prototype has no server, so settings run on their mock.
                'import.meta.env.VITE_PROJECT_SETTINGS_API': JSON.stringify('false'),
              }
            : {}),
        }
      : undefined,
  server:
    mode === 'sprint-demo'
      ? { host: '127.0.0.1', port: 5174, strictPort: true }
      : {
          port: 5173,
          proxy: {
            '/api': {
              target: 'http://localhost:8000',
              changeOrigin: true,
            },
          },
        },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    testTimeout: 15000,
  },
}));
