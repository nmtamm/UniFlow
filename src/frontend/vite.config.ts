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
  define:
    mode === 'sprint-demo'
      ? {
          'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api'),
          'import.meta.env.VITE_TASK_BOARD_API': JSON.stringify('contract'),
          'import.meta.env.VITE_TASK_SPRINT_API': JSON.stringify('true'),
          'import.meta.env.VITE_TASK_SPRINT_MANAGEMENT_API': JSON.stringify('true'),
          'import.meta.env.VITE_TASK_PURPOSE_ASSIGNMENT_API': JSON.stringify('true'),
          'import.meta.env.VITE_TASK_PURPOSE_PROPOSAL_API': JSON.stringify('true'),
          'import.meta.env.VITE_TASK_PERSONAL_API': JSON.stringify('false'),
          'import.meta.env.VITE_TASK_REWORK_API': JSON.stringify('false'),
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
