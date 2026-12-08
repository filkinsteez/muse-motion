import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createServer, loadConfigFromFile, type InlineConfig, type ViteDevServer } from 'vite';
import { errorMessage } from './abort';

export interface RenderServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

export function findFreePort(host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, host, () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => (port ? resolve(port) : reject(new Error('Could not find a free port'))));
    });
  });
}

function isAddressInUse(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | undefined)?.code === 'EADDRINUSE' || /already in use|EADDRINUSE/i.test(errorMessage(err));
}

export interface StartRenderServerOptions {
  repoRoot: string;
  /** Fixed port (strict). Omit to pick a free port. */
  port?: number;
  /** Vite dep-optimizer cache. Kept separate from the editor's so concurrent servers don't clobber each other. */
  cacheDir?: string;
}

/**
 * Starts a Vite dev server rooted at the repo for headless rendering. It reuses vite.config.ts but disables
 * HMR and the file watcher, so files edited mid-render can't reload a page between frames.
 */
export async function startRenderServer(opts: StartRenderServerOptions): Promise<RenderServer> {
  const configPath = path.join(opts.repoRoot, 'vite.config.ts');
  const loaded = fs.existsSync(configPath)
    ? await loadConfigFromFile({ command: 'serve', mode: 'development', isSsrBuild: false, isPreview: false }, configPath, opts.repoRoot, 'silent')
    : null;
  const userConfig = loaded?.config ?? {};

  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = opts.port ?? (await findFreePort());
    const config: InlineConfig = {
      ...userConfig,
      configFile: false,
      root: opts.repoRoot,
      cacheDir: opts.cacheDir ?? path.join(opts.repoRoot, 'node_modules', '.vite-render'),
      logLevel: 'error',
      clearScreen: false,
      server: {
        ...userConfig.server,
        host: '127.0.0.1',
        port,
        strictPort: true,
        open: false,
        hmr: false,
        watch: null,
      },
    };
    let server: ViteDevServer | undefined;
    try {
      server = await createServer(config);
      await server.listen();
      const running = server;
      return {
        url: `http://127.0.0.1:${port}`,
        port,
        close: () => running.close(),
      };
    } catch (err) {
      lastError = err;
      await server?.close().catch(() => undefined);
      if (opts.port !== undefined || !isAddressInUse(err)) break;
    }
  }
  const portNote = opts.port !== undefined ? ` on port ${opts.port}` : '';
  throw new Error(`Could not start the render Vite server${portNote}: ${errorMessage(lastError)}`);
}
