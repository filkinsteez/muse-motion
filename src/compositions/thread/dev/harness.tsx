import { useState, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { pendingLabels, waitUntilReady } from '../../../engine/readiness';
import { parseProject, type Project } from '../../../engine/schema';
import { resolveLines, type ResolvedLine } from '../../../engine/timeline';
import { loadFonts } from '../../../styles/fonts';
import { ConversationHistory } from '../ConversationHistory';
import { COLORS, FRAME } from '../tokens';
import { FIGMA_TITLE, figmaDevLines, figmaDevProject } from './figmaConversation';
import type { HarnessInfo, HarnessWindow } from './harnessApi';

// Query: frame=N (default: everything revealed), project=/projects/x.muse.json&conv=<id>, locale=xx-YY,
// typing=1 (dev conversation), variant=agent-user, title=..., label=0, stroke=1 (Figma's outside frame
// stroke, for comparing against the 397x856 Figma render), hud=1 (scrubber outside the capture area).

interface HarnessData {
  source: string;
  project: Project;
  lines: ResolvedLine[];
  variant: 'agent-agent' | 'agent-user';
  fps: number;
}

const params = new URLSearchParams(window.location.search);
const locale = params.get('locale') ?? 'en-US';
const stroke = params.get('stroke') === '1';
const hud = params.get('hud') === '1';
const assetUrl = (path: string) => '/' + encodeURI(path);

async function loadData(): Promise<HarnessData> {
  const projectPath = params.get('project');
  if (!projectPath) {
    const typing = params.get('typing') === '1';
    return {
      source: 'figma-dev',
      project: figmaDevProject({ typing }),
      lines: figmaDevLines({ typing }),
      variant: 'agent-agent',
      fps: 24,
    };
  }
  const response = await fetch(projectPath);
  if (!response.ok) throw new Error(`Could not load ${projectPath}: ${response.status}`);
  const project = parseProject(await response.json());
  const conversation = project.conversations.find((c) => c.id === params.get('conv')) ?? project.conversations[0];
  if (!conversation) throw new Error(`${projectPath} has no conversations`);
  return {
    source: `${projectPath}#${conversation.id}`,
    project,
    lines: resolveLines(project, conversation.id, locale, 0, 100000),
    variant: conversation.variant,
    fps: project.fps,
  };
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

function Harness(props: { data: HarnessData; initialFrame: number }): JSX.Element {
  const [frame, setFrame] = useState(props.initialFrame);
  setFrameState = setFrame;
  const inset = stroke ? FRAME.outsideStroke : 0;
  const variant = (params.get('variant') as HarnessData['variant'] | null) ?? props.data.variant;
  return (
    <>
      <div
        id="capture"
        style={{ position: 'relative', width: FRAME.width + inset * 2, height: FRAME.height + inset * 2 }}
      >
        {stroke ? (
          <div
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              boxSizing: 'border-box',
              borderRadius: FRAME.radius + inset,
              border: `${inset}px solid ${COLORS.frameStroke}`,
            }}
          />
        ) : null}
        <div
          style={{
            position: 'absolute',
            left: inset,
            top: inset,
            width: FRAME.width,
            height: FRAME.height,
            borderRadius: params.get('corners') === '0' ? undefined : FRAME.radius,
            overflow: 'hidden',
          }}
        >
          <ConversationHistory
            lines={props.data.lines}
            frame={frame}
            fps={props.data.fps}
            locale={locale}
            variant={variant}
            title={params.get('title') ?? (props.data.source === 'figma-dev' ? FIGMA_TITLE : undefined)}
            project={props.data.project}
            assetUrl={assetUrl}
            showPlaceholderLabel={params.get('label') !== '0'}
          />
        </div>
      </div>
      {hud ? (
        <div style={{ position: 'absolute', left: FRAME.width + 40, top: 16, font: '13px system-ui', width: 260 }}>
          <div>
            frame <b>{frame}</b> · {props.data.source}
          </div>
          <input
            type="range"
            min={-24}
            max={Math.max(48, ...props.data.lines.map((l) => l.inFrame + 48))}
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

async function main(): Promise<HarnessInfo> {
  await loadFonts();
  const font = await ensureOptimistic();
  const data = await loadData();
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<Harness data={data} initialFrame={Number(params.get('frame') ?? 100000)} />));
  await waitForIdle();
  return { source: data.source, lines: data.lines.length, variant: data.variant, font, pending: pendingLabels() };
}

const harnessWindow = window as HarnessWindow;
harnessWindow.__threadHarness = {
  ready: main(),
  async setFrame(frame: number) {
    await harnessWindow.__threadHarness!.ready;
    flushSync(() => setFrameState?.(frame));
    await waitForIdle();
  },
};
