import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultPlaywrightCacheDir, findFallbackChromiumExecutable, launchBrowser } from './browser';

function createFakeBinary(filePath: string, executable = true): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, '#!/bin/sh\nexit 0\n', 'utf8');
  if (process.platform !== 'win32') {
    fs.chmodSync(filePath, executable ? 0o755 : 0o644);
  }
  return filePath;
}

describe('Playwright browser cache fallback', () => {
  const tempDirs: string[] = [];
  const originalMuseChromium = process.env.MUSE_CHROMIUM;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalMuseChromium === undefined) delete process.env.MUSE_CHROMIUM;
    else process.env.MUSE_CHROMIUM = originalMuseChromium;
    while (tempDirs.length) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeCacheDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-pw-cache-'));
    tempDirs.push(dir);
    return dir;
  }

  it('computes OS-default Playwright cache directories', () => {
    expect(defaultPlaywrightCacheDir('darwin', {}, '/Users/tester')).toBe(path.join('/Users/tester', 'Library', 'Caches', 'ms-playwright'));
    expect(defaultPlaywrightCacheDir('linux', {}, '/home/tester')).toBe(path.join('/home/tester', '.cache', 'ms-playwright'));
    expect(defaultPlaywrightCacheDir('linux', { XDG_CACHE_HOME: '/var/cache/custom' }, '/home/tester')).toBe(
      path.join('/var/cache/custom', 'ms-playwright'),
    );
    expect(defaultPlaywrightCacheDir('win32', { LOCALAPPDATA: 'C:/Users/tester/AppData/Local' }, 'C:/Users/tester')).toBe(
      path.join('C:/Users/tester/AppData/Local', 'ms-playwright'),
    );
    expect(defaultPlaywrightCacheDir('freebsd', {}, '/home/tester')).toBeUndefined();
  });

  it('prefers the exact revision matching Playwright executablePath, then newest cached revision', () => {
    const cacheDir = makeCacheDir();
    const older = createFakeBinary(
      path.join(cacheDir, 'chromium-1234', 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
    );
    const exact = createFakeBinary(
      path.join(cacheDir, 'chromium-1255', 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
    );
    const newer = createFakeBinary(
      path.join(cacheDir, 'chromium-1300', 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
    );
    createFakeBinary(path.join(cacheDir, 'chromium_tip_of_tree-9999', 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'));

    const expectedFromSandbox =
      '/tmp/empty-pw-dir/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

    expect(
      findFallbackChromiumExecutable('chromium', {
        cacheDir,
        expectedExecutablePath: expectedFromSandbox,
        platform: 'darwin',
        arch: 'arm64',
      }),
    ).toBe(exact);

    expect(
      findFallbackChromiumExecutable('chromium', {
        cacheDir,
        expectedExecutablePath: '/tmp/empty-pw-dir/chromium-1299/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        platform: 'darwin',
        arch: 'arm64',
      }),
    ).toBe(newer);

    fs.rmSync(path.join(cacheDir, 'chromium-1300'), { recursive: true, force: true });
    fs.rmSync(path.join(cacheDir, 'chromium-1255'), { recursive: true, force: true });
    expect(findFallbackChromiumExecutable('chromium', { cacheDir, platform: 'darwin', arch: 'arm64' })).toBe(older);
  });

  it('finds headless shell binaries and supports Linux/Windows layouts while skipping non-executables', () => {
    const cacheDir = makeCacheDir();
    const shellExact = createFakeBinary(path.join(cacheDir, 'chromium_headless_shell-1255', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'));
    createFakeBinary(path.join(cacheDir, 'chromium_headless_shell-1300', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'));

    expect(
      findFallbackChromiumExecutable('chromium-headless-shell', {
        cacheDir,
        expectedExecutablePath: '/tmp/empty/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        platform: 'darwin',
        arch: 'arm64',
      }),
    ).toBe(shellExact);

    const linuxCache = makeCacheDir();
    if (process.platform !== 'win32') {
      createFakeBinary(path.join(linuxCache, 'chromium-1300', 'chrome-linux64', 'chrome'), false);
    }
    const linuxBin = createFakeBinary(path.join(linuxCache, 'chromium-1255', 'chrome-linux64', 'chrome'), true);
    expect(findFallbackChromiumExecutable('chromium', { cacheDir: linuxCache, platform: 'linux', arch: 'x64' })).toBe(linuxBin);

    const winCache = makeCacheDir();
    const winBin = createFakeBinary(path.join(winCache, 'chromium-1255', 'chrome-win64', 'chrome.exe'), false);
    expect(findFallbackChromiumExecutable('chromium', { cacheDir: winCache, platform: 'win32', arch: 'x64' })).toBe(winBin);

    expect(findFallbackChromiumExecutable('chromium', { cacheDir: path.join(cacheDir, 'does-not-exist') })).toBeUndefined();
  });

  it('falls back to cached full Chromium before headless shell when active PLAYWRIGHT_BROWSERS_PATH is empty', async () => {
    delete process.env.MUSE_CHROMIUM;
    const cacheDir = makeCacheDir();
    const fallbackFull = createFakeBinary(
      path.join(
        cacheDir,
        'chromium-1255',
        process.platform === 'darwin'
          ? process.arch === 'arm64'
            ? 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
            : 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
          : process.platform === 'linux'
            ? process.arch === 'arm64'
              ? 'chrome-linux-arm64/chrome'
              : 'chrome-linux64/chrome'
            : 'chrome-win64/chrome.exe',
      ),
    );
    const fakeBrowser = { close: vi.fn() } as unknown as Browser;
    vi.spyOn(chromium, 'executablePath').mockReturnValue('/tmp/empty-pw-dir/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const launchSpy = vi
      .spyOn(chromium, 'launch')
      .mockRejectedValueOnce(new Error("browserType.launch: Executable doesn't exist at /tmp/empty-pw-dir/chromium-1255"))
      .mockResolvedValueOnce(fakeBrowser);

    const browser = await launchBrowser({ fallbackCacheDir: cacheDir });
    expect(browser).toBe(fakeBrowser);
    expect(launchSpy).toHaveBeenCalledTimes(2);
    expect(launchSpy.mock.calls[0]?.[0]).toMatchObject({ channel: 'chromium' });
    expect(launchSpy.mock.calls[1]?.[0]).toMatchObject({ executablePath: fallbackFull });
    expect(launchSpy.mock.calls[1]?.[0]).not.toHaveProperty('channel');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(fallbackFull));
  });

  it('falls back to cached headless shell when full Chromium is unavailable', async () => {
    delete process.env.MUSE_CHROMIUM;
    const cacheDir = makeCacheDir();
    const fallbackShell = createFakeBinary(
      path.join(
        cacheDir,
        'chromium_headless_shell-1255',
        process.platform === 'darwin'
          ? process.arch === 'arm64'
            ? 'chrome-headless-shell-mac-arm64/chrome-headless-shell'
            : 'chrome-headless-shell-mac-x64/chrome-headless-shell'
          : process.platform === 'linux'
            ? process.arch === 'arm64'
              ? 'chrome-headless-shell-linux-arm64/chrome-headless-shell'
              : 'chrome-headless-shell-linux64/chrome-headless-shell'
            : 'chrome-headless-shell-win64/chrome-headless-shell.exe',
      ),
    );
    const fakeBrowser = { close: vi.fn() } as unknown as Browser;
    vi.spyOn(chromium, 'executablePath').mockReturnValue('/tmp/empty-pw-dir/chromium-1255/chrome');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const launchSpy = vi
      .spyOn(chromium, 'launch')
      .mockRejectedValueOnce(new Error("Executable doesn't exist at /tmp/empty-pw-dir/chromium-1255"))
      .mockRejectedValueOnce(new Error("Executable doesn't exist at /tmp/empty-pw-dir/chromium_headless_shell-1255"))
      .mockResolvedValueOnce(fakeBrowser);

    const browser = await launchBrowser({ fallbackCacheDir: cacheDir });
    expect(browser).toBe(fakeBrowser);
    expect(launchSpy).toHaveBeenCalledTimes(3);
    expect(launchSpy.mock.calls[2]?.[0]).toMatchObject({ executablePath: fallbackShell });
  });

  it('throws the install guidance when neither active nor fallback cache has Chromium, and surfaces non-install errors directly', async () => {
    delete process.env.MUSE_CHROMIUM;
    const emptyCache = makeCacheDir();
    vi.spyOn(chromium, 'executablePath').mockReturnValue('/tmp/empty-pw-dir/chromium-1255/chrome');
    const launchSpy = vi
      .spyOn(chromium, 'launch')
      .mockRejectedValueOnce(new Error("Executable doesn't exist at /tmp/empty-pw-dir/chromium-1255"))
      .mockRejectedValueOnce(new Error("Executable doesn't exist at /tmp/empty-pw-dir/chromium_headless_shell-1255"));

    await expect(launchBrowser({ fallbackCacheDir: emptyCache })).rejects.toThrow(
      'Playwright Chromium is not installed. Run `npx playwright install chromium`, then render again.',
    );
    expect(launchSpy).toHaveBeenCalledTimes(2);

    launchSpy.mockReset();
    launchSpy.mockRejectedValueOnce(new Error('SIGTRAP: failed to start sandbox'));
    await expect(launchBrowser({ fallbackCacheDir: emptyCache })).rejects.toThrow(
      'Could not launch headless Chromium: SIGTRAP: failed to start sandbox',
    );
    expect(launchSpy).toHaveBeenCalledTimes(1);
  });
});
