import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright';
import type { FormatId, Frame, Locale } from '../../src/engine/schema';
import type { BubbleBox, FontStatus, LayerId } from '../../src/engine/contracts';
import type { FormatSpec } from '../../src/engine/formats';
import type { PlatformId } from '../../src/overlays/platform/platforms';
import { chunkFrames } from './plan';
import { errorMessage, linkedAbortController, throwIfAborted } from './abort';

export interface RenderPageParams {
  /** URL path of the project JSON, e.g. /projects/x.muse.json */
  project: string;
  format: FormatId;
  layer: LayerId;
  locale: Locale;
  /** URL path of a FrameSourceMap JSON. */
  frameSources?: string;
  beats?: string[];
  /** Draw this platform's UI over the frame (combined 9x16 only; review MP4s, never deliverables). */
  reviewOverlay?: PlatformId;
  /** Draw PLACEHOLDER pills in the frame (hidden by default). */
  placeholderLabels?: boolean;
}

export function renderPageUrl(baseUrl: string, params: RenderPageParams): string {
  const url = new URL('/render.html', baseUrl);
  url.searchParams.set('project', params.project);
  url.searchParams.set('format', params.format);
  url.searchParams.set('layer', params.layer);
  url.searchParams.set('locale', params.locale);
  if (params.frameSources) url.searchParams.set('frameSources', params.frameSources);
  if (params.beats?.length) url.searchParams.set('beats', params.beats.join(','));
  if (params.reviewOverlay) url.searchParams.set('reviewOverlay', params.reviewOverlay);
  if (params.placeholderLabels) url.searchParams.set('placeholderLabels', '1');
  return url.toString();
}

export interface RenderInitInfo {
  durationFrames: number;
  fps: number;
  width: number;
  height: number;
  fonts?: FontStatus[];
  /** Absent on render pages that predate review overlays. */
  reviewOverlay?: PlatformId | null;
}

export interface RenderDiagnostics {
  fonts?: FontStatus[];
  bubbleBoxes?: BubbleBox[];
  mediaErrors?: string[];
}

/** window.__museRender as seen from Node (see src/render-page). */
interface MuseRenderApi {
  init(): Promise<RenderInitInfo>;
  setFrame(frame: number): Promise<void>;
  diagnostics?(opts?: { bubbleBoxes?: boolean }): Promise<RenderDiagnostics>;
}

export interface PageOptions {
  /** Receives every console message from the page (snap prints them); errors are also kept for error messages. */
  onConsole?: (type: string, text: string) => void;
}
type MuseRenderGlobal = { __museRender?: MuseRenderApi };

const BASE_CHROMIUM_ARGS = ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars', '--mute-audio'];
const LINUX_WEBGL_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--disable-dev-shm-usage',
  '--no-sandbox',
];
const LOAD_TIMEOUT_MS = 90_000;
const NOT_INSTALLED = /Executable doesn't exist|playwright install/i;

/**
 * Resolves Chromium launch flags. On Linux (Vercel Sandbox / Docker without a physical GPU),
 * enables ANGLE + SwiftShader WebGL so Three.js Phone3D renders reliably in headless Chromium.
 */
export function chromiumLaunchArgs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  const needsSwiftShader = platform === 'linux' || env.MUSE_CHROMIUM_SWIFTSHADER === '1';
  return needsSwiftShader ? [...BASE_CHROMIUM_ARGS, ...LINUX_WEBGL_ARGS] : [...BASE_CHROMIUM_ARGS];
}

/**
 * Headless Chromium for capture. Defaults to the full Chromium build in new headless mode: it composites on the
 * GPU, so backdrop-filter UI (the thread's glass nav bar) captures 3-5x faster than in the CPU-only headless
 * shell and matches what the editor shows in a desktop browser. MUSE_CHROMIUM=headless-shell forces the shell;
 * it is also the fallback when only the shell is installed.
 */
export async function launchBrowser(): Promise<Browser> {
  const useShell = process.env.MUSE_CHROMIUM === 'headless-shell';
  // Playwright's own SIGINT handler kills Chromium and exits before a job can clean up. Leave Ctrl+C to the
  // process when it handles it (the CLI cancels gracefully); Playwright's exit hook still kills Chromium.
  const options = { headless: true, args: chromiumLaunchArgs(), handleSIGINT: process.listenerCount('SIGINT') === 0 };
  try {
    return await chromium.launch({ ...options, channel: useShell ? undefined : 'chromium' });
  } catch (err) {
    let message = errorMessage(err);
    if (!useShell && NOT_INSTALLED.test(message)) {
      try {
        const browser = await chromium.launch(options);
        console.warn('[render] Full Chromium is not installed; using the slower headless shell. Run `npx playwright install chromium` to fix.');
        return browser;
      } catch (shellErr) {
        message = errorMessage(shellErr);
      }
    }
    if (NOT_INSTALLED.test(message)) {
      throw new Error('Playwright Chromium is not installed. Run `npx playwright install chromium`, then render again.');
    }
    throw new Error(`Could not launch headless Chromium: ${message}`);
  }
}

const TRANSIENT_PAGE_ERROR = /Execution context was destroyed|Target (page, context or browser )?(has been )?closed|Target crashed|Session closed|Page crashed|frame was detached/i;

export function isTransientPageError(err: unknown): boolean {
  return TRANSIENT_PAGE_ERROR.test(errorMessage(err));
}

/** One Playwright page showing render.html for a single (project, format, layer, locale). */
export class RenderPage {
  private cdp: CDPSession | undefined;
  private readonly errors: string[] = [];
  private url = '';
  private transparent = false;
  private fastScreenshots = true;

  private constructor(
    readonly page: Page,
    opts: PageOptions,
  ) {
    page.on('console', (msg) => {
      if (msg.type() === 'error') this.recordError(msg.text());
      opts.onConsole?.(msg.type(), msg.text());
    });
    page.on('pageerror', (err) => {
      this.recordError(`Uncaught ${err.name}: ${err.message}`);
      opts.onConsole?.('pageerror', err.message);
    });
    page.on('crash', () => this.recordError('The page crashed'));
  }

  static async open(context: BrowserContext, opts: PageOptions = {}): Promise<RenderPage> {
    return new RenderPage(await context.newPage(), opts);
  }

  private recordError(text: string): void {
    this.errors.push(text.length > 500 ? `${text.slice(0, 500)}…` : text);
    if (this.errors.length > 40) this.errors.shift();
  }

  /** Last console/page errors, formatted for appending to an error message. */
  errorSuffix(): string {
    const recent = this.errors.slice(-5);
    return recent.length ? `\n  Page errors:\n    ${recent.join('\n    ')}` : '';
  }

  private async session(): Promise<CDPSession> {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    return this.cdp;
  }

  /** Navigates to the render page, runs init(), and sets the screenshot background (transparent for overlays). */
  async load(url: string, transparent: boolean): Promise<RenderInitInfo> {
    this.url = url;
    this.transparent = transparent;
    this.errors.length = 0;
    try {
      await this.page.goto(url, { waitUntil: 'load', timeout: LOAD_TIMEOUT_MS });
      await this.page.waitForFunction(
        () => typeof (globalThis as unknown as MuseRenderGlobal).__museRender?.init === 'function',
        undefined,
        { timeout: LOAD_TIMEOUT_MS },
      );
      const info = await this.page.evaluate(() => (globalThis as unknown as MuseRenderGlobal).__museRender!.init());
      const cdp = await this.session();
      await cdp.send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
      return info;
    } catch (err) {
      throw new Error(`The render page failed to initialize: ${errorMessage(err)}\n  URL: ${url}${this.errorSuffix()}`);
    }
  }

  reload(): Promise<RenderInitInfo> {
    return this.load(this.url, this.transparent);
  }

  /** Renders a timeline time; fractional values are shutter sub-frames. */
  async setFrame(frame: number): Promise<void> {
    try {
      await this.page.evaluate((n) => (globalThis as unknown as MuseRenderGlobal).__museRender!.setFrame(n), frame);
    } catch (err) {
      throw new Error(`Frame ${frame} failed to render: ${errorMessage(err)}${this.errorSuffix()}`);
    }
  }

  /** Fonts, soft media errors, and (unless `bubbleBoxes: false`) measured bubble boxes; undefined on timeout. */
  async diagnostics(opts: { bubbleBoxes?: boolean; timeoutMs?: number } = {}): Promise<RenderDiagnostics | undefined> {
    const timeoutMs = opts.timeoutMs ?? 15_000;
    const run = this.page.evaluate((bubbleBoxes) => {
      const api = (globalThis as unknown as MuseRenderGlobal).__museRender;
      return api?.diagnostics ? api.diagnostics({ bubbleBoxes }) : Promise.resolve(undefined);
    }, opts.bubbleBoxes ?? true);
    const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), timeoutMs).unref());
    return Promise.race([run.catch(() => undefined), timeout]);
  }

  /** Screenshot of the viewport via CDP (avoids Playwright's per-shot background toggling). */
  async capture(type: 'png' | 'jpeg', quality = 95): Promise<Buffer> {
    const cdp = await this.session();
    try {
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: type,
        ...(type === 'jpeg' ? { quality } : {}),
        captureBeyondViewport: false,
        fromSurface: true,
        ...(this.fastScreenshots ? { optimizeForSpeed: true } : {}),
      });
      return Buffer.from(data, 'base64');
    } catch (err) {
      if (this.fastScreenshots && /optimizeForSpeed|Invalid parameters/i.test(errorMessage(err))) {
        this.fastScreenshots = false;
        return this.capture(type, quality);
      }
      throw new Error(`Screenshot failed: ${errorMessage(err)}${this.errorSuffix()}`);
    }
  }
}

/** Pages sharing one browser context sized to a format (viewport = format size, deviceScaleFactor 1). */
export class PagePool {
  private readonly pages: RenderPage[] = [];

  private constructor(
    private readonly context: BrowserContext,
    readonly maxPages: number,
    private readonly pageOptions: PageOptions,
  ) {}

  static async create(browser: Browser, format: FormatSpec, maxPages: number, pageOptions: PageOptions = {}): Promise<PagePool> {
    const context = await browser.newContext({
      viewport: { width: format.width, height: format.height },
      deviceScaleFactor: 1,
      colorScheme: 'light',
    });
    // Full Chromium asks for a favicon; answer it so the 404 doesn't show up as a page error.
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
    return new PagePool(context, Math.max(1, maxPages), pageOptions);
  }

  /**
   * Loads `url` into up to `count` pages and returns them. The first page loads alone so Vite transforms
   * (and optimizes deps) once before the rest load in parallel.
   */
  async load(url: string, transparent: boolean, count: number, signal?: AbortSignal): Promise<{ info: RenderInitInfo; pages: RenderPage[] }> {
    const wanted = Math.max(1, Math.min(this.maxPages, count));
    while (this.pages.length < wanted) this.pages.push(await RenderPage.open(this.context, this.pageOptions));
    const pages = this.pages.slice(0, wanted);
    const info = await pages[0]!.load(url, transparent);
    throwIfAborted(signal);
    await Promise.all(pages.slice(1).map((page) => page.load(url, transparent)));
    throwIfAborted(signal);
    return { info, pages };
  }

  async close(): Promise<void> {
    await this.context.close().catch(() => undefined);
  }
}

/**
 * Runs `work` for every frame, spreading contiguous chunks over the pages (work stealing).
 * Stops all pages at the first failure and waits for in-flight frames before rethrowing.
 */
export async function forEachFrameOnPages(
  pages: readonly RenderPage[],
  frames: readonly Frame[],
  work: (page: RenderPage, frame: Frame) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const chunks = chunkFrames(frames, pages.length);
  const stop = linkedAbortController(signal);
  let next = 0;
  const results = await Promise.allSettled(
    pages.map(async (page) => {
      for (;;) {
        if (stop.signal.aborted) return;
        const chunk = chunks[next++];
        if (!chunk) return;
        for (const frame of chunk) {
          if (stop.signal.aborted) return;
          try {
            await work(page, frame);
          } catch (err) {
            stop.abort(err);
            throw err;
          }
        }
      }
    }),
  );
  throwIfAborted(signal);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}
