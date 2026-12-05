import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: mode === 'prototype' ? { assetsInlineLimit: () => true } : undefined,
  define:
    mode === 'prototype'
      ? {
          'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
          'import.meta.env.VITE_ROUTER_MODE': JSON.stringify('hash'),
          'import.meta.env.VITE_SUMMARY_API': JSON.stringify('false'),
          'import.meta.env.VITE_PROJECT_SETTINGS_API': JSON.stringify('false'),
        }
      : undefined,
  server: {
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
