import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import istanbul from 'vite-plugin-istanbul';
import { defineConfig } from 'vitest/config';

const enableCoverage = process.env.VITE_COVERAGE === 'true';

export default defineConfig(({ mode }) => ({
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
  build: mode === 'prototype' ? { assetsInlineLimit: () => true } : undefined,
  define:
    mode === 'prototype'
      ? {
          'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
          'import.meta.env.VITE_ROUTER_MODE': JSON.stringify('hash'),
          'import.meta.env.VITE_SUMMARY_API': JSON.stringify('false'),
          'import.meta.env.VITE_PROJECT_SETTINGS_API': JSON.stringify('false'),
          'import.meta.env.VITE_PROJECT_API_KEY_API': JSON.stringify('false'),
          'import.meta.env.VITE_AI_KEY_VALIDATE_API': JSON.stringify('false'),
          // The prototype is offline, so its key card opens with preview keys in it.
          'import.meta.env.VITE_PROJECT_API_KEY_SEED': JSON.stringify('true'),
          // Short enough that a demo reaches the out-of-quota dialog while watching.
          'import.meta.env.VITE_AI_QUOTA_WATCH_SECONDS': JSON.stringify('20'),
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
        'src/services/mock/**',
        'src/services/demo/**',
      ],
    },
  },
}));
