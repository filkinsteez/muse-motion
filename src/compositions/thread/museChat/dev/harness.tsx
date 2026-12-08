import { useState, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { pendingLabels, waitUntilReady } from '../../../../engine/readiness';
import { parseProject, type Project } from '../../../../engine/schema';
import { resolveLines, type ResolvedLine } from '../../../../engine/timeline';
import { loadFonts } from '../../../../styles/fonts';
import { MuseChat } from '../MuseChat';
import { chatTimeline, framesFor, typingPlan } from '../timeline';
import { MOTION, SCREEN } from '../tokens';
import { FIGMA_TYPED_PREFIX, figmaChatProject } from './figmaChat';
import type { MuseChatHarnessInfo, MuseChatHarnessWindow } from './harnessApi';

// Query: state=typing|sent|reply (the Figma moments) or frame=N, project=/projects/x.muse.json&conv=<id>,
// locale=xx-YY, type=<seconds> / pause=<seconds> (typing and send-pause timing), keyboard=1 (type over the iOS
// keyboard, as Figma 56:927 does), keys=0 (no key-press flash), figma=1 (Figma's 52px corners on its #f5f5f5
// backdrop), hud=1 (scrubber outside the capture area).

interface HarnessData {
  source: string;
  project: Project;
  lines: ResolvedLine[];
  fps: number;
}

const params = new URLSearchParams(window.location.search);
const locale = params.get('locale') ?? 'en-US';
const hud = params.get('hud') === '1';
const figmaFrame = params.get('figma') === '1';
const assetUrl = (path: string) => '/' + encodeURI(path);
const timing = {
  typeSeconds: params.has('type') ? Number(params.get('type')) : undefined,
  sendPauseSeconds: params.has('pause') ? Number(params.get('pause')) : undefined,
};

async function loadData(): Promise<HarnessData> {
  const projectPath = params.get('project');
  const project = projectPath ? await fetchProject(projectPath) : figmaChatProject();
  const conversation = project.conversations.find((c) => c.id === params.get('conv')) ?? project.conversations[0];
  if (!conversation) throw new Error('project has no conversations');
  return {
    source: `${projectPath ?? 'figma-dev'}#${conversation.id}`,
    project,
    lines: resolveLines(project, conversation.id, locale, 0, 100000),
    fps: project.fps,
  };
}

async function fetchProject(path: string): Promise<Project> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  return parseProject(await response.json());
}

// typing: the instant the typed prefix matches Figma 56:927 (or a third of the way in for other copy);
// sent: once the bubble and keyboard have settled; reply: once the first reply has settled.
function figmaStates(data: HarnessData): MuseChatHarnessInfo['states'] {
  const lines = data.lines.map((l) => ({ inFrame: l.inFrame, typing: l.typing, kind: l.speaker.kind }));
  const timeline = chatTimeline(lines, data.fps, timing);
  const intro = timeline.intro;
  const settle = Math.max(framesFor(MOTION.keyboardSeconds, data.fps), framesFor(MOTION.rowSeconds, data.fps)) + 2;
  let typing = 0;
  if (intro && data.lines[0]) {
    const plan = typingPlan(data.lines[0].text, locale, intro.typeStart, intro.typeEnd - intro.typeStart);
    const prefix = plan.graphemes.join('').startsWith(FIGMA_TYPED_PREFIX) ? Array.from(FIGMA_TYPED_PREFIX).length : Math.ceil(plan.graphemes.length / 3);
    typing = plan.appear[Math.max(0, prefix - 1)] ?? intro.typeStart;
  }
  const sent = (timeline.rows[0]?.appear ?? 0) + settle;
  const reply = (timeline.rows[1]?.appear ?? sent) + settle;
  return { typing, sent, reply };
}

function hasLoadedFace(family: string): boolean {
  let found = false;
  document.fonts.forEach((face) => {
    if (face.family.replace(/["']/g, '') === family && face.status === 'loaded') found = true;
  });
  return found;
}

// The system copy of the font is installed as "Optimistic AI VF App"; alias it for the harness only
// when loadFonts() did not provide "Optimistic AI VF".
async function ensureOptimistic(): Promise<string> {
  if (hasLoadedFace('Optimistic AI VF')) return 'Optimistic AI VF (loadFonts)';
  for (const name of ['Optimistic AI VF App', 'Optimistic AI VF App Regular', 'OptimisticAIVFApp-Regular']) {
    try {
      const face = new FontFace('Optimistic AI VF', `local("${name}")`, { weight: '100 900', style: 'normal' });
      await face.load();
      document.fonts.add(face);
      return `Optimistic AI VF (harness alias of local "${name}")`;
    } catch {
      // try the next local name
    }
  }
  return 'fallback stack (Optimistic AI VF unavailable)';
}

let setFrameState: ((frame: number) => void) | null = null;

function Harness(props: { data: HarnessData; initialFrame: number; end: number }): JSX.Element {
  const [frame, setFrame] = useState(props.initialFrame);
  setFrameState = setFrame;
  return (
    <>
      <div
        id="capture"
        style={{ position: 'relative', width: SCREEN.width, height: SCREEN.height, background: figmaFrame ? '#f5f5f5' : undefined }}
      >
        <div style={{ position: 'absolute', inset: 0, borderRadius: figmaFrame ? 52 : undefined, overflow: 'hidden' }}>
          <MuseChat
            lines={props.data.lines}
            frame={frame}
            fps={props.data.fps}
            locale={locale}
            project={props.data.project}
            assetUrl={assetUrl}
            typeSeconds={timing.typeSeconds}
            sendPauseSeconds={timing.sendPauseSeconds}
            showKeyboard={params.get('keyboard') === '1'}
            keyPress={params.get('keys') !== '0'}
          />
        </div>
      </div>
      {hud ? (
        <div style={{ position: 'absolute', left: SCREEN.width + 40, top: 16, font: '13px system-ui', width: 260 }}>
          <div>
            frame <b>{frame.toFixed(2)}</b> · {props.data.source}
          </div>
          <input
            type="range"
            min={-12}
            max={props.end}
            step={0.25}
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

async function main(): Promise<MuseChatHarnessInfo> {
  await loadFonts();
  const font = await ensureOptimistic();
  const data = await loadData();
  const states = figmaStates(data);
  const state = params.get('state') as keyof typeof states | null;
  const initialFrame = Number(params.get('frame') ?? (state && state in states ? states[state] : states.reply));
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<Harness data={data} initialFrame={initialFrame} end={states.reply + 24} />));
  await waitForIdle();
  return { source: data.source, lines: data.lines.length, font, states, pending: pendingLabels() };
}

const harnessWindow = window as MuseChatHarnessWindow;
harnessWindow.__museChatHarness = {
  ready: main(),
  async setFrame(frame: number) {
    await harnessWindow.__museChatHarness!.ready;
    flushSync(() => setFrameState?.(frame));
    await waitForIdle();
  },
};
