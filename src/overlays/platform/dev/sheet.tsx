import { Fragment, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { loadFonts } from '../../../styles/fonts';
import { PlatformOverlay, type PlatformOverlayTheme } from '../PlatformOverlay';
import { PLATFORM_CANVAS, PLATFORM_IDS, PLATFORM_LABELS, isPlatformId, type PlatformId } from '../platforms';
import type { SheetInfo, SheetWindow } from './sheetApi';

// Contact sheet of 9:16 frames under each platform overlay. Query:
//   frames=/cache/a.png,/cache/b.png  labels=Phone,Scene  platforms=none,reels,tiktok,shorts
//   safe=1 (safe zones)  regions=1 (UI group boxes)  nav=1 (Reels tab bar)  theme=contrast  opacity=0.8
//   progress=0.3  label=1 (review badge)  scale=0.3 (cell size)  chrome=0 (bare cells, for full-size captures)
// Without frames it shows a synthetic frame. Capture script: capture.ts next to this file.

type Column = PlatformId | 'none';

interface SheetFrame {
  url: string;
  label: string;
}

const params = new URLSearchParams(window.location.search);
const list = (key: string) =>
  (params.get(key) ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const SYNTHETIC = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#6b7a99"/><stop offset="1" stop-color="#d9c7b0"/></linearGradient><pattern id="p" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0H0V120" fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="2"/></pattern></defs><rect width="1080" height="1920" fill="url(#g)"/><rect width="1080" height="1920" fill="url(#p)"/><text x="540" y="960" font-family="system-ui" font-size="56" text-anchor="middle" fill="#fff">synthetic 9:16 frame</text></svg>`,
)}`;

function readFrames(): SheetFrame[] {
  const urls = list('frames');
  const labels = list('labels');
  if (!urls.length) return [{ url: SYNTHETIC, label: 'Synthetic' }];
  return urls.map((url, i) => ({ url, label: labels[i] ?? url.split('/').pop() ?? url }));
}

function readColumns(): Column[] {
  const requested = list('platforms');
  const columns = (requested.length ? requested : ['none', ...PLATFORM_IDS]).filter((c): c is Column => c === 'none' || isPlatformId(c));
  return columns.length ? columns : ['none', ...PLATFORM_IDS];
}

const frames = readFrames();
const columns = readColumns();
const chrome = params.get('chrome') !== '0';
const scale = Number(params.get('scale') ?? (chrome ? 0.3 : 1)) || 0.3;
const cellW = Math.round(PLATFORM_CANVAS.width * scale);
const cellH = Math.round(PLATFORM_CANVAS.height * scale);
const overlay = {
  showSafeZone: params.get('safe') === '1',
  showRegions: params.get('regions') === '1',
  bottomNav: params.get('nav') === '1',
  theme: (params.get('theme') === 'contrast' ? 'contrast' : 'app') as PlatformOverlayTheme,
  opacity: Number(params.get('opacity') ?? 1),
  progress: Number(params.get('progress') ?? 0.3),
  label: params.get('label') === '1',
};
const TEXT = { fontFamily: '"Inter Variable", system-ui, sans-serif', color: '#e8e9ec' } as const;

function Sheet(): JSX.Element {
  const header = chrome ? '120px ' : '';
  return (
    <div id="sheet" style={{ ...TEXT, display: 'inline-block', padding: chrome ? 24 : 0 }}>
      {chrome ? (
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 14 }}>
          Platform UI overlays (approximate mock-ups){overlay.showSafeZone ? ' · safe zones outlined' : ''}
          {overlay.bottomNav ? ' · Reels tab bar on' : ''}
        </div>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: `${header}repeat(${columns.length}, ${cellW}px)`, gap: chrome ? 14 : 0 }}>
        {chrome ? <div /> : null}
        {chrome
          ? columns.map((c) => (
              <div key={c} style={{ fontSize: 15, fontWeight: 600, textAlign: 'center' }}>
                {c === 'none' ? 'Clean frame' : PLATFORM_LABELS[c]}
              </div>
            ))
          : null}
        {frames.map((frame) => (
          <Fragment key={frame.url}>
            {chrome ? <div style={{ fontSize: 14, alignSelf: 'center' }}>{frame.label}</div> : null}
            {columns.map((c) => (
              <div key={c} data-cell={`${frame.label}|${c}`} style={{ position: 'relative', width: cellW, height: cellH, overflow: 'hidden', background: '#000' }}>
                <img src={frame.url} alt="" width={cellW} height={cellH} style={{ display: 'block', width: cellW, height: cellH }} />
                {c === 'none' ? null : <PlatformOverlay platform={c} {...overlay} />}
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

async function main(): Promise<SheetInfo> {
  await loadFonts();
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<Sheet />));
  const failed: string[] = [];
  await Promise.all(
    [...document.images].map((img) =>
      img.decode().catch(() => {
        failed.push(img.src);
      }),
    ),
  );
  await document.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return { frames: frames.length, cells: frames.length * columns.length, failed: [...new Set(failed)] };
}

(window as SheetWindow).__overlaySheet = { ready: main() };
