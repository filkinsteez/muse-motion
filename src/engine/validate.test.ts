import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BubbleBox, FontStatus, ValidationInput, Warning, WarningCode } from './contracts';
import { emptyLocaleOverrides } from './defaults';
import type { Asset, CardBeat, Conversation, Line, Participant, PhoneBeat, Project, Rect, SceneBeat } from './schema';
import { parseProject } from './schema';
import { validate } from './validate';

function participant(id: string, displayName: string, ownerLabel: string, kind: Participant['kind'] = 'agent'): Participant {
  return { id, kind, displayName, ownerLabel, color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} };
}

const plate: Asset = { id: 'plate', kind: 'video', path: 'assets/plates/p.mov', width: 1000, height: 1000, fps: 24, source: { type: 'file' } };
const screenImage: Asset = { id: 'screen-img', kind: 'image', path: 'assets/images/s.png', width: 1179, height: 2556, source: { type: 'file' } };
const device: Asset = {
  id: 'device',
  kind: 'device',
  path: 'assets/devices/d.png',
  width: 1000,
  height: 2000,
  device: { screen: { x: 50, y: 50, width: 900, height: 1900, radius: 100 } },
  source: { type: 'file' },
};

const pickupLines: Line[] = [
  { id: 'l1', speaker: 'a', text: "Can Dan cover Thursday's 1:30 pickup?", inFrame: 5 },
  { id: 'l2', speaker: 'b', text: 'Yes, Dan can do it.', inFrame: 55 },
  { id: 'l3', speaker: 'a', text: "Done. Dan's on pickup.", inFrame: 103 },
];
const LONG_REQUEST = "Check who can cover Thursday's early school pickup and update our family hub.";

function pickup(lines: Line[] = pickupLines): Conversation {
  return { id: 'pickup', variant: 'agent-agent', participants: ['a', 'b'], lines };
}

function request(text = 'Check pickup.'): Conversation {
  return { id: 'request', variant: 'agent-user', participants: ['you', 'a'], lines: [{ id: 'r1', speaker: 'you', text, inFrame: 6 }] };
}

function scene(overrides: Partial<SceneBeat> = {}): SceneBeat {
  return { id: 'scene', type: 'scene', durationFrames: 168, plate: 'plate', plateLayout: {}, conversation: 'pickup', characterZones: [], ...overrides };
}

function phone(overrides: Partial<PhoneBeat> = {}): PhoneBeat {
  return {
    id: 'phone',
    type: 'phone',
    durationFrames: 96,
    device: { kind: 'asset', asset: 'device' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
    layout: {},
    screen: [{ kind: 'image', atFrame: 0, asset: 'screen-img' }],
    screenStartFrame: 24,
    background: { kind: 'transparent' },
    ...overrides,
  };
}

function card(overrides: Partial<CardBeat> = {}): CardBeat {
  return { id: 'end', type: 'card', durationFrames: 96, text: 'Muse.', background: '#fff', color: '#111', ...overrides };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    schemaVersion: 1,
    id: 'test',
    name: 'Test',
    revision: 0,
    createdAt: '',
    updatedAt: '',
    fps: 24,
    formats: ['9x16', '16x9', '4x5'],
    defaultLocale: 'en-US',
    locales: { 'en-US': emptyLocaleOverrides() },
    readingSpeed: { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 },
    participants: [participant('a', 'Jollybot', 'Your Muse'), participant('b', 'Nomos', "Dan's Muse"), participant('you', 'Maya', 'You', 'user')],
    assets: [plate, screenImage, device],
    conversations: [pickup(), request()],
    beats: [scene()],
    ...overrides,
  };
}

function run(p: Project, extra: Partial<ValidationInput> = {}): Warning[] {
  return validate({ project: p, format: '9x16', locale: 'en-US', ...extra });
}

function only(warnings: Warning[], code: WarningCode): Warning[] {
  return warnings.filter((w) => w.code === code);
}

function box(lineId: string, rect: Rect, visibleFrom = 0, visibleTo = 168): BubbleBox {
  return { beatId: 'scene', lineId, speaker: 'a', rect, visibleFrom, visibleTo };
}

describe('validate: baseline', () => {
  it('reports nothing for a clean project', () => {
    expect(run(project())).toEqual([]);
  });

  it('produces stable, unique ids sorted by severity', () => {
    const p = project({
      assets: [{ ...plate, fps: 30, placeholder: true }, screenImage, device],
      beats: [phone({ device: { kind: 'placeholder' }, durationFrames: 40, layout: { '9x16': { cx: 540, cy: 1800, height: 1240 } } }), scene()],
    });
    const first = run(p);
    const second = run(p);
    expect(second.map((w) => w.id)).toEqual(first.map((w) => w.id));
    expect(new Set(first.map((w) => w.id)).size).toBe(first.length);
    const order = { error: 0, warning: 1, info: 2 };
    const ranks = first.map((w) => order[w.severity]);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });
});

describe('validate: bubbles', () => {
  it('bubble-overlap: flags rects that intersect while both are visible', () => {
    const warnings = only(
      run(project(), { bubbleBoxes: [box('l1', { x: 100, y: 300, width: 400, height: 100 }, 5), box('l2', { x: 300, y: 350, width: 400, height: 100 }, 55)] }),
      'bubble-overlap',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'warning', beatId: 'scene', lineId: 'l2', format: '9x16', locale: 'en-US', frame: 55 });
    expect(warnings[0].message).toContain('2.3 s');
  });

  it('bubble-overlap: ignores bubbles that are never on screen together or only touch', () => {
    const rect = { x: 100, y: 300, width: 200, height: 100 };
    expect(only(run(project(), { bubbleBoxes: [box('l1', rect, 5, 50), box('l2', rect, 55)] }), 'bubble-overlap')).toEqual([]);
    expect(only(run(project(), { bubbleBoxes: [box('l1', rect), box('l2', { ...rect, x: 300 })] }), 'bubble-overlap')).toEqual([]);
  });

  it('bubble-offframe: flags bubbles past the frame edge (and not also as unsafe)', () => {
    const warnings = run(project(), { bubbleBoxes: [box('l1', { x: 900, y: 600, width: 300, height: 100 }, 5)] });
    expect(only(warnings, 'bubble-offframe')).toHaveLength(1);
    expect(only(warnings, 'bubble-offframe')[0]).toMatchObject({ severity: 'error', lineId: 'l1', format: '9x16' });
    expect(only(warnings, 'bubble-offframe')[0].message).toContain('right edge by 120 px');
    expect(only(warnings, 'bubble-unsafe')).toEqual([]);
  });

  it('bubble-unsafe: flags bubbles inside the frame but outside the safe area', () => {
    const warnings = only(run(project(), { bubbleBoxes: [box('l1', { x: 100, y: 1450, width: 300, height: 100 }, 5)] }), 'bubble-unsafe');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('bottom safe margin by 60 px');
  });

  it('bubble-covers-character: maps plate-normalized zones through the plate fit per format', () => {
    const p = project({
      beats: [scene({ plateLayout: { '9x16': { mode: 'contain', scale: 1, offsetX: 0, offsetY: 0 } }, characterZones: [{ x: 0.5, y: 0.25, width: 0.4, height: 0.5 }] })],
    });
    // 9x16: the 1000x1000 plate shows at (0, 420) 1080x1080, so the zone spans x 540–972, y 690–1230.
    const boxes = [box('l1', { x: 600, y: 700, width: 300, height: 100 }, 5), box('l2', { x: 100, y: 300, width: 300, height: 100 }, 55)];
    const warnings = only(run(p, { bubbleBoxes: boxes }), 'bubble-covers-character');
    expect(warnings.map((w) => w.lineId)).toEqual(['l1']);
    // 16x9 covers 1920x1920 at (0, -420): the zone starts at x 960, clear of the same box.
    expect(only(run(p, { format: '16x9', bubbleBoxes: boxes }), 'bubble-covers-character')).toEqual([]);
  });

  it('skips boxes for beats that are not in the timeline', () => {
    const p = project({ beats: [scene({ enabled: false })] });
    expect(run(p, { bubbleBoxes: [box('l1', { x: 900, y: 600, width: 300, height: 100 })] })).toEqual([]);
  });
});

describe('validate: line timing', () => {
  it('line-too-brief: compares on-screen time with the min read time', () => {
    const p = project({ conversations: [pickup([{ id: 'l3', speaker: 'a', text: "Done. Dan's on pickup.", inFrame: 140 }])] });
    const warnings = only(run(p), 'line-too-brief');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'warning', beatId: 'scene', lineId: 'l3', locale: 'en-US', frame: 140 });
    expect(warnings[0].message).toContain('1.2 s (28 f)');
    expect(warnings[0].message).toContain('1.9 s (45 f)');
  });

  it('line-too-brief: uses the locale text, and locale retiming fixes it', () => {
    const ja = { ...emptyLocaleOverrides(), text: { l1: '木曜1時半のお迎え、ダンさん行けますか？', l2: 'はい、ダンが行けます。', l3: '完了！お迎えはダンさんに決まりました。' } };
    const p = project({ locales: { 'en-US': emptyLocaleOverrides(), 'ja-JP': ja } });
    expect(only(run(p), 'line-too-brief')).toEqual([]);
    expect(only(run(p, { locale: 'ja-JP' }), 'line-too-brief').map((w) => w.lineId)).toEqual(['l3']);
    const retimed = project({ locales: { 'en-US': emptyLocaleOverrides(), 'ja-JP': { ...ja, timing: { l3: { inFrame: 80 } } } } });
    expect(only(run(retimed, { locale: 'ja-JP' }), 'line-too-brief')).toEqual([]);
  });

  it('line-too-brief: checks thread rows against the cut', () => {
    const p = project({
      conversations: [pickup(), request(LONG_REQUEST)],
      beats: [phone({ screen: [{ kind: 'thread', atFrame: 0, conversation: 'request', template: 'conversationHistory' }] })],
    });
    const warnings = only(run(p), 'line-too-brief');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ beatId: 'phone', lineId: 'r1', frame: 30 });
    expect(warnings[0].message).toMatch(/^Thread row/);
    expect(warnings[0].message).toContain('2.8 s (66 f)');
  });

  it('line-too-brief: flags a card that is too short to read (info)', () => {
    const warnings = only(run(project({ beats: [card({ durationFrames: 48, text: 'Get more done together, with Muse.' })] })), 'line-too-brief');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'info', beatId: 'end' });
    expect(warnings[0].lineId).toBeUndefined();
  });

  it('line-out-of-beat: flags cues that never appear', () => {
    const p = project({ conversations: [pickup([pickupLines[0], { ...pickupLines[2], inFrame: 200 }])] });
    const warnings = run(p);
    expect(only(warnings, 'line-out-of-beat')).toHaveLength(1);
    expect(only(warnings, 'line-out-of-beat')[0]).toMatchObject({ severity: 'error', lineId: 'l3', frame: 167 });
    expect(only(warnings, 'line-out-of-beat')[0].message).toContain('never appears');
    expect(only(warnings, 'line-too-brief')).toEqual([]);
  });

  it('line-out-of-beat: flags in/out points beyond the beat and inverted ranges', () => {
    const p = project({
      conversations: [
        pickup([
          { ...pickupLines[0], inFrame: -10 },
          { ...pickupLines[1], outFrame: 300 },
          { ...pickupLines[2], inFrame: 50, outFrame: 40 },
        ]),
      ],
    });
    const ids = only(run(p), 'line-out-of-beat').map((w) => `${w.id}|${w.severity}`);
    expect(ids).toContain('line-out-of-beat:scene:l1:en-US:in|warning');
    expect(ids).toContain('line-out-of-beat:scene:l2:en-US:out|warning');
    expect(ids).toContain('line-out-of-beat:scene:l3:en-US|error');
  });

  it('line-out-of-beat: honors conversationStart', () => {
    const p = project({ beats: [scene({ conversationStart: 70 })] });
    expect(only(run(p), 'line-out-of-beat')).toHaveLength(1);
  });
});

describe('validate: phone', () => {
  const thread = { kind: 'thread', atFrame: 0, conversation: 'request', template: 'conversationHistory' } as const;

  it('phone-action-before-settle: flags a screen clock that starts before the phone settles', () => {
    const warnings = only(run(project({ beats: [phone({ screen: [thread], screenStartFrame: 10 })] })), 'phone-action-before-settle');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'warning', beatId: 'phone', frame: 10 });
    expect(warnings[0].message).toContain('0.8 s');
  });

  it('phone-action-before-settle: ignores static screens, and direction none settles at once', () => {
    expect(only(run(project({ beats: [phone({ screenStartFrame: 10 })] })), 'phone-action-before-settle')).toEqual([]);
    const still = phone({ screen: [thread], screenStartFrame: 0, entrance: { direction: 'none', startFrame: 0, durationFrames: 20, easing: 'linear' } });
    expect(only(run(project({ beats: [still] })), 'phone-action-before-settle')).toEqual([]);
  });

  it('phone-action-before-settle: flags screen cuts during the entrance', () => {
    const p = project({ beats: [phone({ screen: [{ kind: 'image', atFrame: 0, asset: 'screen-img' }, { kind: 'image', atFrame: 10, asset: 'screen-img' }] })] });
    expect(only(run(p), 'phone-action-before-settle').map((w) => w.id)).toEqual(['phone-action-before-settle:phone:screen:1']);
  });

  it('phone-hold-short: needs 1.5 s between settle and the cut or exit', () => {
    const short = only(run(project({ beats: [phone({ durationFrames: 50 })] })), 'phone-hold-short');
    expect(short).toHaveLength(1);
    expect(short[0].message).toContain('1.3 s (30 f)');
    expect(short[0].message).toContain('cut');
    const exiting = only(run(project({ beats: [phone({ exit: { direction: 'bottom', startFrame: 40, durationFrames: 16, easing: 'easeInCubic' } })] })), 'phone-hold-short');
    expect(exiting).toHaveLength(1);
    expect(exiting[0].message).toContain('exit');
    expect(only(run(project({ beats: [phone()] })), 'phone-hold-short')).toEqual([]);
  });

  it('phone-offframe: flags a rest position outside the frame, per format', () => {
    const p = project({ beats: [phone({ layout: { '9x16': { cx: 540, cy: 1700, height: 1240 } } })] });
    const warnings = only(run(p), 'phone-offframe');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'error', format: '9x16' });
    expect(warnings[0].message).toContain('bottom edge by 400 px');
    expect(only(run(p, { format: '16x9' }), 'phone-offframe')).toEqual([]);
  });

  it('space screen: flags stand-ins (placeholderReason or the default Field Notebook) and warns if animated build runs past the beat end', () => {
    const ok = project({
      beats: [
        phone({
          durationFrames: 96,
          screenStartFrame: 24,
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', animate: true, placeholderReason: 'Field Notebook stand-in' }],
        }),
      ],
    });
    expect(only(run(ok), 'placeholder').map((w) => w.id)).toEqual(['placeholder:phone:screen:0']);
    expect(only(run(ok), 'phone-hold-short')).toEqual([]);

    const overrun = project({
      beats: [
        phone({
          durationFrames: 64,
          screenStartFrame: 24,
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'family-hub', animate: true }],
        }),
      ],
    });
    expect(only(run(overrun), 'placeholder')).toEqual([]);
    expect(only(run(overrun), 'phone-hold-short').map((w) => w.id)).toEqual(['phone-hold-short:phone:screen:0:space-build']);

    const staticSpace = project({
      beats: [
        phone({
          durationFrames: 64,
          screenStartFrame: 10,
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', animate: false }],
        }),
      ],
    });
    expect(only(run(staticSpace), 'phone-hold-short')).toEqual([]);
    expect(only(run(staticSpace), 'phone-action-before-settle')).toEqual([]);
    expect(only(run(staticSpace), 'placeholder').map((w) => w.message)).toEqual([expect.stringContaining('Field Notebook stand-in')]);
  });
});

describe('validate: project-level', () => {
  it('placeholder: flags placeholder devices, screens, agent-user threads and assets (info)', () => {
    const p = project({
      assets: [{ ...plate, placeholder: true }, screenImage, device, { ...screenImage, id: 'unused', placeholder: true }],
      beats: [
        phone({
          device: { kind: 'placeholder' },
          screen: [
            { kind: 'placeholder', atFrame: 0, title: 'PLACEHOLDER — approved capture needed' },
            { kind: 'thread', atFrame: 30, conversation: 'request', template: 'conversationHistory' },
          ],
        }),
        scene(),
      ],
    });
    const warnings = only(run(p), 'placeholder');
    expect(warnings.map((w) => w.id).sort()).toEqual([
      'placeholder:asset:plate',
      'placeholder:phone:device',
      'placeholder:phone:screen:0',
      'placeholder:phone:screen:1:agent-user',
    ]);
    expect(warnings.every((w) => w.severity === 'info')).toBe(true);
    expect(warnings.find((w) => w.id === 'placeholder:phone:screen:0')?.message).toContain('approved capture needed');
  });

  it('placeholder: the museChat template is the approved user-chat design, so agent-user threads in it are not flagged', () => {
    const p = project({
      beats: [phone({ screen: [{ kind: 'thread', atFrame: 0, conversation: 'request', template: 'museChat' }] }), scene()],
    });
    expect(only(run(p), 'placeholder').map((w) => w.id)).toEqual([]);
  });

  it('font-fallback: reports a missing Optimistic AI VF, and Noto Sans JP only when CJK is in play', () => {
    const fonts = (optimistic: boolean, noto: boolean): FontStatus[] => [
      { family: 'Optimistic AI VF', loaded: optimistic },
      { family: 'Inter Variable', loaded: true },
      { family: 'Noto Sans JP Variable', loaded: noto },
    ];
    const missing = only(run(project(), { fonts: fonts(false, true) }), 'font-fallback');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ id: 'font-fallback:optimistic', severity: 'info' });
    expect(missing[0].message).toContain('Inter');
    expect(only(run(project(), { fonts: fonts(true, true) }), 'font-fallback')).toEqual([]);
    expect(only(run(project()), 'font-fallback')).toEqual([]);
    expect(only(run(project(), { fonts: fonts(true, false) }), 'font-fallback')).toEqual([]);
    expect(only(run(project(), { locale: 'ja-JP', fonts: fonts(true, false) }), 'font-fallback').map((w) => w.id)).toEqual(['font-fallback:noto-sans-jp:ja-JP']);
  });

  it('missing-asset: flags unknown asset, conversation and speaker references', () => {
    const p = project({
      conversations: [pickup([...pickupLines, { id: 'l4', speaker: 'zed', text: 'Who?', inFrame: 120 }]), request()],
      beats: [
        scene({ plate: 'nope' }),
        phone({ screen: [{ kind: 'image', atFrame: 0, asset: 'gone' }, { kind: 'thread', atFrame: 40, conversation: 'ghost', template: 'conversationHistory' }] }),
      ],
    });
    const ids = only(run(p), 'missing-asset').map((w) => w.id).sort();
    expect(ids).toEqual(['missing-asset:phone:gone', 'missing-asset:phone:screen:1:conversation', 'missing-asset:pickup:l4:speaker', 'missing-asset:scene:nope']);
    expect(only(run(p), 'missing-asset').every((w) => w.severity === 'error')).toBe(true);
  });

  it('fps-mismatch: flags video assets at another frame rate', () => {
    const at = (fps: number | undefined) => only(run(project({ assets: [{ ...plate, fps }, screenImage, device] })), 'fps-mismatch');
    expect(at(30)).toHaveLength(1);
    expect(at(30)[0].message).toContain('30 fps but the project is 24 fps');
    expect(at(23.976)[0].message).toContain('23.976 fps');
    expect(at(24)).toEqual([]);
    expect(at(undefined)).toEqual([]);
  });

  it('missing-asset and fps-mismatch: checks CardBeat.plate just like SceneBeat.plate', () => {
    const pMissing = project({ beats: [card({ plate: 'missing-closing' })] });
    expect(only(run(pMissing), 'missing-asset').map((w) => w.id)).toEqual(['missing-asset:end:missing-closing']);

    const clip30: Asset = { id: 'closing-30', kind: 'video', path: 'assets/plates/c.mov', width: 1920, height: 1080, fps: 30, source: { type: 'file' } };
    const pFps = project({ assets: [plate, screenImage, device, clip30], beats: [card({ plate: 'closing-30' })] });
    expect(only(run(pFps), 'fps-mismatch')).toHaveLength(1);
    expect(only(run(pFps), 'fps-mismatch')[0]?.beatId).toBe('end');
  });

  it('CardBeat.phone: allows intentional bottom overflow for rising top-1/3 phone, validates assets, screens, and space build', () => {
    const cleanComposite = project({
      beats: [
        card({
          durationFrames: 90,
          text: 'Bring your people and plans together, with Muse Network.',
          phone: {
            device: { kind: 'webgl3d', finish: 'natural-titanium' },
            entrance: { direction: 'bottom', startFrame: 6, durationFrames: 22, easing: 'easeOutQuint' },
            layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
            screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
            screenStartFrame: 28,
          },
        }),
      ],
    });
    const cleanWarnings = run(cleanComposite, { format: '16x9' });
    expect(only(cleanWarnings, 'phone-offframe')).toEqual([]);
    expect(only(cleanWarnings, 'placeholder')).toEqual([]);
    expect(only(cleanWarnings, 'phone-hold-short')).toEqual([]);
    expect(only(cleanWarnings, 'phone-action-before-settle')).toEqual([]);

    // Phone completely below the bottom edge or spilling off the left/top edge IS flagged as phone-offframe
    const completelyBelow = project({
      beats: [
        card({
          durationFrames: 90,
          phone: {
            device: { kind: 'webgl3d' },
            entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
            layout: { '16x9': { cx: 960, cy: 2000, height: 1520 } },
            screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: false }],
            screenStartFrame: 0,
          },
        }),
      ],
    });
    expect(only(run(completelyBelow, { format: '16x9' }), 'phone-offframe')).toHaveLength(1);

    // Missing device model, screen asset, and thread conversation inside CardBeat.phone are caught
    const brokenRefs = project({
      beats: [
        card({
          durationFrames: 90,
          phone: {
            device: { kind: 'webgl3d', modelAsset: 'missing-glb' },
            entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
            layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
            screen: [
              { kind: 'image', atFrame: 0, asset: 'missing-screen' },
              { kind: 'thread', atFrame: 40, conversation: 'missing-convo', template: 'museChat' },
            ],
            screenStartFrame: 0,
          },
        }),
      ],
    });
    expect(only(run(brokenRefs, { format: '16x9' }), 'missing-asset').map((w) => w.id).sort()).toEqual([
      'missing-asset:end:missing-glb',
      'missing-asset:end:missing-screen',
      'missing-asset:end:screen:1:conversation',
    ]);

    // Animated muse-network build running past beat end is flagged
    const shortSpace = project({
      beats: [
        card({
          durationFrames: 48,
          phone: {
            device: { kind: 'webgl3d' },
            entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
            layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
            screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
            screenStartFrame: 24,
          },
        }),
      ],
    });
    expect(only(run(shortSpace, { format: '16x9' }), 'phone-hold-short').map((w) => w.id)).toContain(
      'phone-hold-short:end:screen:0:space-build',
    );
  });

  it('deviceOverlays: allows intentional bottom overflow, validates assets, screens, settle, hold, and space build', () => {
    const clean = project({
      beats: [card({ durationFrames: 144, text: 'Bring your people and plans together, with Muse Network.' })],
      deviceOverlays: [
        {
          id: 'muse-network-phone',
          label: 'Muse Network UI (phone)',
          enabled: true,
          startFrame: 44,
          durationFrames: 100,
          device: { kind: 'webgl3d', finish: 'natural-titanium' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
          layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
          screenStartFrame: 24,
        },
      ],
    });
    const cleanWarnings = run(clean, { format: '16x9' });
    expect(only(cleanWarnings, 'phone-offframe')).toEqual([]);
    expect(only(cleanWarnings, 'placeholder')).toEqual([]);
    expect(only(cleanWarnings, 'phone-hold-short')).toEqual([]);
    expect(only(cleanWarnings, 'phone-action-before-settle')).toEqual([]);

    // Completely below the frame or missing references are caught
    const broken = project({
      beats: [card({ durationFrames: 144 })],
      deviceOverlays: [
        {
          id: 'ov-bad',
          enabled: true,
          startFrame: 20,
          durationFrames: 48,
          device: { kind: 'webgl3d', modelAsset: 'missing-glb' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
          layout: { '16x9': { cx: 960, cy: 2000, height: 1520 } },
          screen: [
            { kind: 'image', atFrame: 0, asset: 'missing-img' },
            { kind: 'thread', atFrame: 12, conversation: 'missing-convo', template: 'museChat' },
          ],
          screenStartFrame: 10,
        },
      ],
    });
    const brokenWarnings = run(broken, { format: '16x9' });
    expect(only(brokenWarnings, 'phone-offframe')).toHaveLength(1);
    expect(only(brokenWarnings, 'phone-action-before-settle').length).toBeGreaterThanOrEqual(1);
    expect(only(brokenWarnings, 'phone-hold-short')).toHaveLength(1);
    expect(only(brokenWarnings, 'missing-asset').map((w) => w.id).sort()).toEqual([
      'missing-asset:ov-bad:missing-glb',
      'missing-asset:ov-bad:missing-img',
      'missing-asset:ov-bad:screen:1:conversation',
    ]);
  });

  it('validates dual-phone deviceOverlays with anodized finishes, poses, and owner references', () => {
    const cleanDual = project({
      beats: [card({ durationFrames: 144, text: 'Bring your people together.' })],
      deviceOverlays: [
        {
          id: 'phone-a',
          label: 'Phone A',
          enabled: true,
          startFrame: 0,
          durationFrames: 144,
          lane: 0,
          zOrder: 0,
          pairId: 'pair-1',
          owner: 'you',
          device: { kind: 'webgl3d', finish: 'cobalt' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
          poses: [
            {
              id: 'swap-a',
              startFrame: 60,
              durationFrames: 24,
              easing: 'easeInOutCubic',
              layout: { '16x9': { cx: 630, cy: 560, height: 670 } },
              yawDeg: -14,
              depth: -1,
              arcX: -0.55,
              opacity: 0.55,
            },
          ],
          layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
          screen: [{ kind: 'thread', atFrame: 0, conversation: 'request', template: 'museChat' }],
          screenStartFrame: 20,
        },
        {
          id: 'phone-b',
          label: 'Phone B',
          enabled: true,
          startFrame: 0,
          durationFrames: 144,
          lane: 1,
          zOrder: 1,
          pairId: 'pair-1',
          owner: 'b',
          device: { kind: 'webgl3d', finish: 'terracotta' },
          entrance: { direction: 'bottom', startFrame: 4, durationFrames: 20, easing: 'easeOutQuint' },
          poses: [
            { id: 'init-b', startFrame: 0, durationFrames: 0, easing: 'easeInOutCubic', depth: -1, opacity: 0.55 },
            {
              id: 'swap-b',
              startFrame: 60,
              durationFrames: 24,
              easing: 'easeInOutCubic',
              layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
              yawDeg: 5,
              depth: 0,
              arcX: 0.55,
              opacity: 1,
            },
          ],
          layout: { '16x9': { cx: 1290, cy: 560, height: 670 } },
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
          screenStartFrame: 24,
        },
      ],
    });
    expect(only(run(cleanDual, { format: '16x9' }), 'missing-asset')).toEqual([]);
    expect(only(run(cleanDual, { format: '16x9' }), 'phone-offframe')).toEqual([]);

    // Flags unknown owner and off-frame pose layout
    const badDual = structuredClone(cleanDual);
    badDual.deviceOverlays![0]!.owner = 'ghost-user';
    badDual.deviceOverlays![0]!.poses![0]!.layout!['16x9'] = { cx: -400, cy: 540, height: 800 };
    const warnings = run(badDual, { format: '16x9' });
    expect(only(warnings, 'missing-asset').map((w) => w.id)).toContain('missing-asset:phone-a:owner');
    expect(only(warnings, 'phone-offframe').map((w) => w.id)).toContain('phone-offframe:phone-a:pose:swap-a:16x9');
  });

  it('locale-missing-text: flags untranslated lines and cards used by enabled beats', () => {
    const ja = { ...emptyLocaleOverrides(), text: { l1: '木曜1時半のお迎え、ダンさん行けますか？' } };
    const p = project({
      locales: { 'en-US': emptyLocaleOverrides(), 'ja-JP': ja },
      beats: [scene(), phone({ enabled: false, screen: [{ kind: 'thread', atFrame: 0, conversation: 'request', template: 'conversationHistory' }] }), card()],
    });
    const warnings = only(run(p, { locale: 'ja-JP' }), 'locale-missing-text');
    expect(warnings.filter((w) => w.severity === 'warning').map((w) => w.id).sort()).toEqual([
      'locale-missing-text:card:end:ja-JP',
      'locale-missing-text:l2:ja-JP',
      'locale-missing-text:l3:ja-JP',
    ]);
    expect(warnings.filter((w) => w.severity === 'info').map((w) => w.id).sort()).toEqual([
      'locale-missing-text:participant:a:ja-JP',
      'locale-missing-text:participant:b:ja-JP',
    ]);
    expect(only(run(p), 'locale-missing-text')).toEqual([]);
  });
});

const FIXTURE = new URL('../../projects/parents-school-pickup.muse.json', import.meta.url);

describe.skipIf(!existsSync(FIXTURE))('validate: fixture locales', () => {
  const fixture = existsSync(FIXTURE) ? parseProject(JSON.parse(readFileSync(FIXTURE, 'utf8'))) : undefined;

  it.each(['ja-JP', 'de-DE'])('%s translates every line, label and card used by enabled beats', (locale) => {
    if (!fixture) return;
    expect(only(validate({ project: fixture, format: '9x16', locale }), 'locale-missing-text')).toEqual([]);
  });

  it.each(['en-US', 'ja-JP', 'de-DE'])('%s gives every scene bubble its read time', (locale) => {
    if (!fixture) return;
    const sceneIds = new Set(fixture.beats.filter((b) => b.type === 'scene').map((b) => b.id));
    const brief = only(validate({ project: fixture, format: '9x16', locale }), 'line-too-brief').filter((w) => w.beatId && sceneIds.has(w.beatId));
    expect(brief).toEqual([]);
  });
});
