import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import type { PhoneBeat, Project } from '../../engine/schema';
import { seekToLine } from '../navigation';
import { getState, setState } from '../store';
import {
  computeTypingPreviewTarget,
  findMuseChatThread,
  museChatCueVisual,
  resolveMuseChatTiming,
} from './museChatCue';

function makeProactivePizzaProject(): { project: Project; beat: PhoneBeat } {
  const project = createEmptyProject('Pizza');
  project.fps = 24;
  project.participants = [
    {
      id: 'you',
      kind: 'user',
      displayName: 'Maya',
      ownerLabel: 'You',
      color: { bubbleFill: '#e3ebff', bubbleText: '#0b1b33', label: '#3a5bd9' },
      sceneAnchors: {},
    },
    {
      id: 'muse-a',
      kind: 'agent',
      displayName: 'Your Muse',
      ownerLabel: 'Your Muse',
      isOwnMuse: true,
      color: { bubbleFill: '#ececee', bubbleText: '#2a2a2a', label: '#3e5a8c' },
      sceneAnchors: {},
    },
  ];
  project.conversations = [
    {
      id: 'request',
      title: "Jimmy's Pizza",
      variant: 'agent-user',
      participants: ['muse-a', 'you'],
      lines: [
        { id: 'pizza-req-1', speaker: 'muse-a', text: 'Heads up, 6pm opened up.', inFrame: 0 },
        { id: 'pizza-req-2', speaker: 'you', text: 'yeah!', inFrame: 97, outFrame: 103, typing: true },
      ],
    },
  ];
  const beat: PhoneBeat = {
    id: 'request-phone',
    type: 'phone',
    durationFrames: 132,
    device: { kind: 'placeholder' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
    layout: {},
    screen: [
      {
        kind: 'thread',
        atFrame: 0,
        conversation: 'request',
        template: 'museChat',
        typeSeconds: 0.5,
        sendPauseSeconds: 0.25,
      },
    ],
    screenStartFrame: 6,
    background: { kind: 'color', color: '#ffffff' },
  };
  project.beats = [beat];
  return { project, beat };
}

describe('museChatCue', () => {
  it('resolves proactive typed reply timing and ignores stale short outFrame on the timeline pill', () => {
    const { project, beat } = makeProactivePizzaProject();
    const thread = findMuseChatThread(beat, 'request');
    expect(thread?.index).toBe(0);

    const { timeline, offset } = resolveMuseChatTiming(project, beat, thread!.state, 'en-US');
    expect(offset).toBe(6);
    expect(timeline.intro).toEqual({ lineIndex: 1, typeStart: 97, typeEnd: 109, send: 115 });

    // Agent prompt spans from its beat-relative start through beat end
    expect(museChatCueVisual(beat, timeline, 0, offset, 6)).toEqual({
      startFrame: 6,
      endFrame: 132,
      isTypedIntro: false,
    });

    // Proactive typed user line ignores stale outFrame=103 and spans typeStart (103) through beat end (132)
    // with typing ending at 115 and send at 121.
    expect(museChatCueVisual(beat, timeline, 1, offset, 103)).toEqual({
      startFrame: 103,
      endFrame: 132,
      typingEndFrame: 115,
      sendFrame: 121,
      isTypedIntro: true,
    });
  });

  it('omits typingEndFrame/sendFrame when typeSeconds is 0', () => {
    const { project, beat } = makeProactivePizzaProject();
    const thread = findMuseChatThread(beat, 'request')!;
    const { timeline, offset } = resolveMuseChatTiming(project, beat, thread.state, 'en-US', {
      typeSeconds: 0,
      sendPauseSeconds: 0.25,
    });
    expect(timeline.intro).toEqual({ lineIndex: 1, typeStart: 97, typeEnd: 97, send: 97 });
    expect(museChatCueVisual(beat, timeline, 1, offset, 103)).toEqual({
      startFrame: 103,
      endFrame: 132,
      typingEndFrame: undefined,
      sendFrame: undefined,
      isTypedIntro: true,
    });
  });

  it('computes WYSIWYG typing preview frames cleanly without moving an already-active playhead', () => {
    const intro = { lineIndex: 1, typeStart: 97, typeEnd: 109, send: 115 };
    const offset = 6; // beat frames: typeStart=103, typeEnd=115, send=121

    // Playhead at f108 (00:04:12, mid-typing): stays untouched for every typing control
    expect(computeTypingPreviewTarget(108, 132, 0, intro, offset, 'typeSeconds')).toBeNull();
    expect(computeTypingPreviewTarget(108, 132, 0, intro, offset, 'typeVariation')).toBeNull();
    expect(computeTypingPreviewTarget(108, 132, 0, intro, offset, 'typeSeed')).toBeNull();
    expect(computeTypingPreviewTarget(108, 132, 0, intro, offset, 'sendPauseSeconds')).toBeNull();

    // Playhead outside [103, 121] seeks into the active range
    expect(computeTypingPreviewTarget(10, 132, 0, intro, offset, 'typeSeconds')).toBe(109);
    expect(computeTypingPreviewTarget(128, 132, 0, intro, offset, 'typeSeconds')).toBe(109);
    expect(computeTypingPreviewTarget(10, 132, 0, intro, offset, 'typeVariation')).toBe(109);
    expect(computeTypingPreviewTarget(10, 132, 0, intro, offset, 'sendPauseSeconds')).toBe(118);

    // Playhead in send-pause [115..121]: Send pause stays put, but Variation/Shuffle seeks into active typing
    expect(computeTypingPreviewTarget(118, 132, 0, intro, offset, 'sendPauseSeconds')).toBeNull();
    expect(computeTypingPreviewTarget(118, 132, 0, intro, offset, 'typeVariation')).toBe(109);
    expect(computeTypingPreviewTarget(118, 132, 0, intro, offset, 'typeSeed')).toBe(109);

    // Untyped (typeSeconds=0): seeks to send frame only if before send
    const untyped = { lineIndex: 1, typeStart: 97, typeEnd: 97, send: 97 };
    expect(computeTypingPreviewTarget(20, 132, 0, untyped, offset, 'typeSeconds')).toBe(103);
    expect(computeTypingPreviewTarget(110, 132, 0, untyped, offset, 'typeSeconds')).toBeNull();

    // No intro -> never moves playhead
    expect(computeTypingPreviewTarget(10, 132, 0, null, offset, 'typeSeconds')).toBeNull();
  });
});

describe('seekToLine for museChat cues', () => {
  beforeEach(() => {
    const { project } = makeProactivePizzaProject();
    setState({
      project,
      projectKey: 'pizza',
      locale: 'en-US',
      frame: 0,
      playing: false,
      selection: { beatId: 'request-phone', conversationId: 'request' },
    });
  });

  it('ignores stale short outFrame when deciding if playhead is already inside a museChat line', () => {
    // Playhead at f122 (after send, still inside beat [103..132]) should NOT jump back to f108
    setState({ frame: 122 });
    seekToLine('request', 'pizza-req-2', true);
    expect(getState().frame).toBe(122);

    // Playhead outside [103..132] seeks cleanly into the typing window (103 + 10 = 113)
    setState({ frame: 10 });
    seekToLine('request', 'pizza-req-2', true);
    expect(getState().frame).toBe(113);
  });
});
