import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { parseProject } from '../../engine/schema';
import { resolveLines } from '../../engine/timeline';
import { labelStyle, notchedAvatarRingStyle, notchedBadgeGeometry, notchedLabelStyle } from './bubbleStyle';
import { bubbleMetrics } from './metrics';
import { bubbleSpecs, measureKey, sceneParticipants } from './specs';
import { SpeechBubble } from './SpeechBubble';

describe('bubbleStyle.labelStyle', () => {
  it('preserves exact measured line height and gap while adding frosted white halo legibility', () => {
    for (const format of ['9x16', '16x9', '4x5'] as const) {
      const m = bubbleMetrics(format);
      const left = labelStyle(m, 'left', '#1E4B8F');
      const right = labelStyle(m, 'right', '#8C4A0E');
      const center = labelStyle(m, 'center', '#1E4B8F');

      expect(left.height).toBe(m.labelLineHeight);
      expect(left.lineHeight).toBe(`${m.labelLineHeight}px`);
      expect(left.marginBottom).toBe(m.labelGap);
      expect(left.color).toBe('#1E4B8F');
      expect(left.background).toBe('rgba(255, 255, 255, 0.9)');
      expect(left.backdropFilter).toContain('blur(');
      expect(left.borderRadius).toBe(9999);
      expect(left.textShadow).toContain('rgba(255, 255, 255');
      expect(left.boxShadow).toContain('rgba(255, 255, 255');

      // Indented text aligns cleanly to m.labelInset for left/right and stays symmetric for center.
      expect(Number(left.marginLeft) + Number(left.paddingLeft)).toBe(Math.round(m.labelInset));
      expect(left.marginRight).toBe(0);
      expect(Number(right.marginRight) + Number(right.paddingRight)).toBe(Math.round(m.labelInset));
      expect(right.marginLeft).toBe(0);
      expect(center.marginLeft).toBe(0);
      expect(center.marginRight).toBe(0);
    }
  });

  it('computes left-aligned single-owner notched corner geometry with clean white cutout clearance across formats', () => {
    for (const format of ['9x16', '16x9', '4x5'] as const) {
      const m = bubbleMetrics(format);
      const geom = notchedBadgeGeometry(m);

      // Generously sized circular human owner badge with crisp pure-white cutout ring.
      expect(m.notchOwnerSize).toBeGreaterThanOrEqual(Math.round(m.fontSize * 1.6));
      expect(m.notchRing).toBeGreaterThanOrEqual(4);

      // Badge anchors at the top-left corner (left: 0, top: 0) and carves into the pill.
      expect(geom.ownerLeft).toBe(0);
      expect(geom.ownerTop).toBe(0);
      expect(geom.badgeRight).toBe(geom.ownerOuter);
      expect(geom.ownerOuter).toBeGreaterThan(geom.pillTop);

      // Pill top padding clears the white cutout notch so first-line text never collides.
      expect(geom.pillPadTop).toBeGreaterThan(geom.ownerCutoutDepth);

      // Speaker label sits left-aligned immediately beside the owner badge and above the pill top edge.
      expect(geom.labelLeft).toBeGreaterThan(geom.badgeRight);
      expect(geom.labelTop + m.labelLineHeight).toBeLessThan(geom.pillTop);

      const ringStyle = notchedAvatarRingStyle(m.notchOwnerSize, m.notchRing, geom.ownerLeft, geom.ownerTop, 3);
      expect(ringStyle.background).toBe('#FFFFFF');
      expect(ringStyle.width).toBe(geom.ownerOuter);
      expect(ringStyle.borderRadius).toBe(9999);

      const labelCss = notchedLabelStyle(m, '#1E4B8F');
      expect(labelCss.color).toBe('#1E4B8F');
      expect(labelCss.height).toBe(m.labelLineHeight);
    }
  });

  it('renders only the single circular owner portrait left-aligned at the notched corner even when anchor align is right', () => {
    const project = parseProject({
      ...createEmptyProject('owner-avatar-test'),
      participants: [
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Jollybot',
          ownerLabel: 'Your Muse',
          avatar: 'avatar-muse',
          ownerAvatar: 'avatar-person',
          color: { bubbleFill: '#DCEBFF', bubbleText: '#0F1E33', label: '#1E4B8F' },
          sceneAnchors: { '16x9': { x: 520, y: 120, align: 'right', maxWidth: 460 } },
        },
      ],
      assets: [
        { id: 'avatar-muse', kind: 'avatar', path: 'assets/avatars/plush-cap.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'avatar-person', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
      ],
      conversations: [
        {
          id: 'conv',
          variant: 'agent-agent',
          participants: ['muse-a'],
          lines: [{ id: 'l1', speaker: 'muse-a', text: 'Can Dan cover Thursday?', inFrame: 0 }],
        },
      ],
    });

    const lines = resolveLines(project, 'conv', 'en-US', 0, 60);
    const participants = sceneParticipants(project, 'conv', 'en-US', lines);
    const specsWith = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project);
    const specsWithout = bubbleSpecs(lines, participants, FORMATS['16x9'], true);

    expect(specsWith[0]?.ownerAvatar?.path).toBe('assets/avatars/pickup-person-maya.png');
    expect(specsWithout[0]?.ownerAvatar).toBeUndefined();
    expect(measureKey(specsWith, '16x9', 'en-US')).not.toBe(measureKey(specsWithout, '16x9', 'en-US'));

    const m = bubbleMetrics('16x9');
    const geom = notchedBadgeGeometry(m);
    const html = renderToStaticMarkup(
      createElement(SpeechBubble, {
        line: lines[0]!,
        spec: specsWith[0]!,
        measured: { lineId: 'l1', width: 320, height: 150, pillWidth: 320, pillHeight: 111, labelHeight: geom.pillTop },
        rect: { x: 100, y: 100, width: 320, height: 150 },
        frame: 12,
        beatDuration: 60,
        format: '16x9',
        locale: 'en-US',
        fps: 24,
        assetUrl: (p: string) => '/' + p,
      }),
    );
    expect(html).toContain('data-bubble-notched="1"');
    expect(html).toContain('data-bubble-owner-avatar');
    expect(html).toContain('/assets/avatars/pickup-person-maya.png');
    expect(html).not.toContain('/assets/avatars/plush-cap.png');
    expect(html).toContain(`left:${geom.labelLeft}px`);
    expect(html).toContain('Your Muse');
  });

  it('respects scene-wide speakerAvatars and per-line showAvatar overrides', () => {
    const project = parseProject({
      ...createEmptyProject('avatar-toggle-test'),
      participants: [
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Jollybot',
          ownerLabel: 'Your Muse',
          ownerAvatar: 'avatar-person-a',
          color: { bubbleFill: '#DCEBFF', bubbleText: '#0F1E33', label: '#1E4B8F' },
          sceneAnchors: { '16x9': { x: 520, y: 120, align: 'right', maxWidth: 460 } },
        },
        {
          id: 'muse-b',
          kind: 'agent',
          displayName: 'Nomos',
          ownerLabel: "Dan's Muse",
          ownerAvatar: 'avatar-person-b',
          color: { bubbleFill: '#FCE4C8', bubbleText: '#2D1C0B', label: '#8C4A0E' },
          sceneAnchors: { '16x9': { x: 1400, y: 160, align: 'left', maxWidth: 460 } },
        },
      ],
      assets: [
        { id: 'avatar-person-a', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'avatar-person-b', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
      ],
      conversations: [
        {
          id: 'conv',
          variant: 'agent-agent',
          participants: ['muse-a', 'muse-b'],
          lines: [
            { id: 'l1', speaker: 'muse-a', text: 'Line 1', inFrame: 0 },
            { id: 'l2', speaker: 'muse-b', text: 'Line 2', inFrame: 24, showAvatar: false },
            { id: 'l3', speaker: 'muse-a', text: 'Line 3', inFrame: 48, showAvatar: true },
          ],
        },
      ],
    });

    const lines = resolveLines(project, 'conv', 'en-US', 0, 120);
    const participants = sceneParticipants(project, 'conv', 'en-US', lines);

    // 1. Scene-wide speakerAvatars = true: l1 inherits true, l2 hides via showAvatar: false, l3 stays shown
    const sceneOn = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project, true);
    expect(sceneOn[0]?.ownerAvatar?.path).toBe('assets/avatars/pickup-person-maya.png');
    expect(sceneOn[1]?.ownerAvatar).toBeUndefined();
    expect(sceneOn[2]?.ownerAvatar?.path).toBe('assets/avatars/pickup-person-maya.png');

    // 2. Scene-wide speakerAvatars = false: l1 inherits false, l2 false, l3 overrides with showAvatar: true
    const sceneOff = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project, false);
    expect(sceneOff[0]?.ownerAvatar).toBeUndefined();
    expect(sceneOff[1]?.ownerAvatar).toBeUndefined();
    expect(sceneOff[2]?.ownerAvatar?.path).toBe('assets/avatars/pickup-person-maya.png');

    // 3. Toggling changes measureKey so BubbleMeasureLayer / LayoutProbe immediately re-measure
    expect(measureKey(sceneOn, '16x9', 'en-US')).not.toBe(measureKey(sceneOff, '16x9', 'en-US'));
  });
});

describe('bubbleSpecs consecutive speaker label deduplication', () => {
  const makeTwoMuseProject = (
    lines: Array<{
      id: string;
      speaker: string;
      text: string;
      inFrame: number;
      outFrame?: number;
      showAvatar?: boolean;
      positions?: { '16x9'?: { x: number; y: number } };
    }>,
  ) =>
    parseProject({
      ...createEmptyProject('consecutive-speaker-test'),
      participants: [
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Jollybot',
          ownerLabel: 'Your Muse',
          ownerAvatar: 'avatar-person-a',
          color: { bubbleFill: '#CFF5E4', bubbleText: '#0B2E22', label: '#116B4B' },
          sceneAnchors: { '16x9': { x: 482, y: 76, align: 'right', maxWidth: 386 } },
        },
        {
          id: 'muse-b',
          kind: 'agent',
          displayName: 'Nomos',
          ownerLabel: "Dan's Muse",
          ownerAvatar: 'avatar-person-b',
          color: { bubbleFill: '#E8DCFF', bubbleText: '#231442', label: '#5D34B8' },
          sceneAnchors: { '16x9': { x: 1446, y: 140, align: 'left', maxWidth: 378 } },
        },
      ],
      assets: [
        { id: 'avatar-person-a', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'avatar-person-b', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
      ],
      conversations: [
        {
          id: 'pickup',
          variant: 'agent-agent',
          participants: ['muse-a', 'muse-b'],
          lines,
        },
      ],
    });

  it('omits duplicate labels on consecutive same-speaker bubbles while preserving labels on alternating speakers', () => {
    const project = makeTwoMuseProject([
      { id: 'pickup-1', speaker: 'muse-a', text: 'Can Dan cover Thursday’s school pickup?', inFrame: 5 },
      { id: 'pickup-2', speaker: 'muse-b', text: 'His calendar looks free. Confirming with him…', inFrame: 51 },
      { id: 'pickup-3', speaker: 'muse-b', text: 'He said yes, he’ll get the kids!', inFrame: 76, positions: { '16x9': { x: 1436, y: 420 } } },
      { id: 'pickup-3b', speaker: 'muse-b', text: 'All set on his calendar.', inFrame: 90 },
      { id: 'pickup-4', speaker: 'muse-a', text: 'Great. Updating the family calendar.', inFrame: 105 },
    ]);

    const lines = resolveLines(project, 'pickup', 'en-US', 0, 176);
    const participants = sceneParticipants(project, 'pickup', 'en-US', lines);
    const specs = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project, true);

    expect(specs.map((s) => [s.id, s.label, Boolean(s.ownerAvatar)])).toEqual([
      ['pickup-1', 'Your Muse', true],
      ['pickup-2', "Dan's Muse", true],
      ['pickup-3', undefined, false],
      ['pickup-3b', undefined, false],
      ['pickup-4', 'Your Muse', true],
    ]);

    // Follow-up bubble renders a clean pill without a repeated speaker label or notched badge.
    const followUpHtml = renderToStaticMarkup(
      createElement(SpeechBubble, {
        line: lines[2]!,
        spec: specs[2]!,
        measured: { lineId: 'pickup-3', width: 320, height: 80, pillWidth: 320, pillHeight: 80, labelHeight: 0 },
        rect: { x: 1446, y: 310, width: 320, height: 80 },
        frame: 80,
        beatDuration: 176,
        format: '16x9',
        locale: 'en-US',
        fps: 24,
        assetUrl: (p: string) => '/' + p,
      }),
    );
    expect(followUpHtml).not.toContain('data-bubble-label');
    expect(followUpHtml).not.toContain('data-bubble-notched');
    expect(followUpHtml).toContain('He said yes, he’ll get the kids!');
  });

  it('orders by (inFrame, index) and ignores blank lines when detecting consecutive same-speaker follow-ups', () => {
    const project = makeTwoMuseProject([
      { id: 'l2', speaker: 'muse-b', text: 'Dad’s in!', inFrame: 89 },
      { id: 'blank', speaker: 'muse-a', text: '   ', inFrame: 60 },
      { id: 'l1', speaker: 'muse-b', text: 'Calendar looks free…', inFrame: 49 },
    ]);

    const lines = resolveLines(project, 'pickup', 'en-US', 0, 176);
    const participants = sceneParticipants(project, 'pickup', 'en-US', lines);
    const specs = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project, false);
    const byId = new Map(specs.map((s) => [s.id, s]));

    expect(byId.get('l1')?.label).toBe("Dan's Muse");
    expect(byId.get('l2')?.label).toBeUndefined();
  });

  it('restores the speaker label when the prior bubble already left the screen or when showAvatar: true forces a header', () => {
    const project = makeTwoMuseProject([
      { id: 'a1', speaker: 'muse-a', text: 'First', inFrame: 5, outFrame: 40 },
      { id: 'a2', speaker: 'muse-a', text: 'After exit', inFrame: 50 },
      { id: 'a3', speaker: 'muse-a', text: 'Forced avatar group', inFrame: 75, showAvatar: true },
    ]);

    const lines = resolveLines(project, 'pickup', 'en-US', 0, 176);
    const participants = sceneParticipants(project, 'pickup', 'en-US', lines);
    const specs = bubbleSpecs(lines, participants, FORMATS['16x9'], true, project, false);

    expect(specs.map((s) => [s.id, s.label, Boolean(s.ownerAvatar)])).toEqual([
      ['a1', 'Your Muse', false],
      ['a2', 'Your Muse', false],
      ['a3', 'Your Muse', true],
    ]);
  });
});
