import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const apiPort = process.env.MUSE_API_PORT ?? '8787';

export default defineConfig({
  root: '.',
  plugins: [react(), tailwindcss()],
  resolve: {
    // shadcn/ui imports. Keep in sync with tsconfig.json `paths` and vitest.config.ts.
    alias: { '@': path.join(repoRoot, 'src') },
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
      '/.well-known': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
    fs: { allow: [repoRoot] },
    watch: {
      ignored: ['**/exports/**', '**/cache/**', '**/projects/versions/**', '**/projects/dev/**'],
    },
  },
  optimizeDeps: {
    entries: ['index.html', 'render.html', 'dev/*.html'],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'zod',
      'zustand',
      'radix-ui',
      'class-variance-authority',
      'cn',
      'lucide-react',
      'sonner',
      'cmdk',
      'react-resizable-panels',
    ],
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        index: path.join(repoRoot, 'index.html'),
        render: path.join(repoRoot, 'render.html'),
      },
    },
  },
});
