import { useState, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createEmptyProject } from '../../../engine/defaults';
import { pendingLabels, waitUntilReady } from '../../../engine/readiness';
import { parseProject, type Project } from '../../../engine/schema';
import { loadFonts } from '../../../styles/fonts';
import { spaceBuildEndFrame } from '../animation';
import { FamilyHubSpace } from '../familyHub/FamilyHubSpace';
import type { FamilyHubState } from '../familyHub/timeline';
import { InvoicesSpace } from '../invoices/InvoicesSpace';
import { SharedSpace, SPACE_SCREEN } from '../SharedSpace';
import { SkiLiftTicketsSpace } from '../skiLiftTickets/SkiLiftTicketsSpace';
import { isSkiLiftState } from '../skiLiftTickets/timeline';
import { SkiWeekendSpace } from '../skiWeekend/SkiWeekendSpace';
import { isSkiState } from '../skiWeekend/timeline';
import { DEFAULT_SPACE, isSpaceId } from '../spaces';
import type { SpaceHarnessInfo, SpaceHarnessWindow } from './harnessApi';

// Query: space=field-notebook|family-hub|invoices|ski-weekend, frame=N (default: payoff finished), fps=24,
// locale=xx-YY, state=before|after|reaction (family hub / invoices) or before|booked|packing (ski weekend) for a
// static Figma state, project=/projects/x.muse.json&beat=<id>
// (localized space:<beat>:<key> strings), build=0 (static), reason=... (placeholder label), label=1|0 (force
// the placeholder label on/off; by default it shows only with reason, so Figma captures stay label-free),
// hud=1 (scrubber outside the capture area).

const params = new URLSearchParams(window.location.search);
const fps = Number(params.get('fps') ?? 24);
const spaceParam = params.get('space');
const space = isSpaceId(spaceParam) ? spaceParam : DEFAULT_SPACE;
const state = params.get('state') as FamilyHubState | null;
const skiState = params.get('state');
const assetUrl = (path: string) => '/' + encodeURI(path);

async function loadProject(): Promise<{ source: string; project: Project }> {
  const path = params.get('project');
  if (!path) return { source: 'empty dev project', project: createEmptyProject('space harness') };
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return { source: path, project: parseProject(await response.json()) };
}

let setFrameState: ((frame: number) => void) | null = null;

function Harness(props: { project: Project; initialFrame: number }): JSX.Element {
  const [frame, setFrame] = useState(props.initialFrame);
  setFrameState = setFrame;
  const end = spaceBuildEndFrame(space, fps);
  const common = {
    frame,
    fps,
    locale: params.get('locale') ?? props.project.defaultLocale,
    project: props.project,
    assetUrl,
    showPlaceholderLabel: params.has('label') ? params.get('label') !== '0' : params.has('reason'),
    beatId: params.get('beat') ?? 'payoff-phone',
    placeholderReason: params.get('reason') ?? undefined,
  };
  return (
    <>
      <div id="capture" style={{ position: 'relative', width: SPACE_SCREEN.width, height: SPACE_SCREEN.height }}>
        {space === 'family-hub' && state ? (
          <FamilyHubSpace {...common} animate={false} state={state} />
        ) : space === 'invoices' && (state === 'before' || state === 'after') ? (
          <InvoicesSpace {...common} animate={false} state={state} />
        ) : space === 'ski-weekend' && isSkiState(skiState) ? (
          <SkiWeekendSpace {...common} animate={false} state={skiState} />
        ) : space === 'ski-lift-tickets' && isSkiLiftState(skiState) ? (
          <SkiLiftTicketsSpace {...common} animate={false} state={skiState} />
        ) : (
          <SharedSpace {...common} space={space} build={params.get('build') !== '0'} />
        )}
      </div>
      {params.get('hud') === '1' ? (
        <div style={{ position: 'absolute', left: SPACE_SCREEN.width + 40, top: 16, font: '13px system-ui', width: 260 }}>
          <div>
            {space} · frame <b>{frame}</b> / payoff ends {end}
          </div>
          <input
            type="range"
            min={-12}
            max={end + 24}
            value={frame}
            onChange={(e) => setFrame(Number(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>
      ) : null}
    </>
  );
}

async function waitForIdle(): Promise<void> {
  await waitUntilReady(15000);
  await document.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function main(): Promise<SpaceHarnessInfo> {
  const fonts = await loadFonts();
  const { source, project } = await loadProject();
  const root = createRoot(document.getElementById('root')!);
  const initialFrame = Number(params.get('frame') ?? spaceBuildEndFrame(space, fps) + 24);
  flushSync(() => root.render(<Harness project={project} initialFrame={initialFrame} />));
  await waitForIdle();
  const font = fonts.map((f) => `${f.family}:${f.loaded ? 'ok' : 'missing'}`).join(', ');
  return { source: `${space}${state ? `/${state}` : ''} · ${source}`, buildEnd: spaceBuildEndFrame(space, fps), font, pending: pendingLabels() };
}

const harnessWindow = window as SpaceHarnessWindow;
harnessWindow.__spaceHarness = {
  ready: main(),
  async setFrame(frame: number) {
    await harnessWindow.__spaceHarness!.ready;
    flushSync(() => setFrameState?.(frame));
    await waitForIdle();
  },
};
