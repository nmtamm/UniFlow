import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import istanbul from 'vite-plugin-istanbul';
import { defineConfig } from 'vitest/config';

const enableCoverage = process.env.VITE_COVERAGE === 'true';

export default defineConfig(({ mode }) => {
  if (mode === 'prototype') {
    throw new Error('Offline HTML prototypes are archived; the live frontend has no prototype mode.');
  }
  return ({
  cacheDir: process.env.VITE_CACHE_DIR || undefined,
  plugins: [
    react(),
    ...(enableCoverage
      ? [
          istanbul({
            include: 'src/**',
            exclude: ['node_modules', 'src/test/**', '**/*.test.*', '**/*.spec.*'],
            extension: ['.ts', '.tsx'],
            requireEnv: false,
            forceBuildInstrument: enableCoverage,
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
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
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/test/**',
        'src/main.tsx',
        '**/*.d.ts',
        '**/*.test.*',
        '**/*.spec.*',
        '**/*.mock.ts',
        '**/index.ts',
      ],
    },
  },
  });
});
