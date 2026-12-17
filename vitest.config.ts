import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const sharedExclude = ['**/node_modules/**', 'dist/**', 'exports/**', 'cache/**'];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.join(path.dirname(fileURLToPath(import.meta.url)), 'src') },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['**/*.test.{ts,tsx}'],
          exclude: [...sharedExclude, '**/*.dom.test.tsx'],
        },
      },
      {
        extends: true,
        resolve: {
          alias: { 'lottie-web': path.join(path.dirname(fileURLToPath(import.meta.url)), 'src/engine/media/lottieWebStub.ts') },
        },
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.dom.test.tsx'],
          exclude: sharedExclude,
        },
      },
    ],
  },
});
