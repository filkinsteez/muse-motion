import { activeScreenIndex } from '../../compositions/screens/screenState';
import { newId } from '../../engine/defaults';
import type { Beat, CardBeat, Conversation, PhoneBeat, Project, SceneBeat, ScreenState } from '../../engine/schema';
import { copyBeatStrings, copyScreenStrings, remapScreenStrings } from './edit';

export type BeatType = Beat['type'];

export const BEAT_TYPE_LABEL: Record<BeatType, string> = { phone: 'Phone', scene: 'Scene', card: 'Card' };

export function beatName(beat: Beat): string {
  return beat.label?.trim() || `${BEAT_TYPE_LABEL[beat.type]} beat`;
}

function last<T extends Beat['type']>(project: Project, type: T): Extract<Beat, { type: T }> | undefined {
  for (let i = project.beats.length - 1; i >= 0; i--) {
    const b = project.beats[i];
    if (b.type === type) return b as Extract<Beat, { type: T }>;
  }
  return undefined;
}

export function makeConversation(project: Project, variant: Conversation['variant']): Conversation {
  const agents = project.participants.filter((p) => p.kind === 'agent').map((p) => p.id);
  const user = project.participants.find((p) => p.kind === 'user')?.id;
  const participants = variant === 'agent-agent' ? agents.slice(0, 2) : [user, agents[0]].filter((x): x is string => !!x);
  const n = project.conversations.length + 1;
  return { id: newId('conv'), title: `Conversation ${n}`, variant, participants, lines: [] };
}

export function makeBeat(project: Project, type: BeatType, conversationHint?: string): { beat: Beat; conversation?: Conversation } {
  const fps = project.fps;
  switch (type) {
    case 'phone': {
      const prev = last(project, 'phone');
      const beat: PhoneBeat = {
        id: newId('beat'),
        type: 'phone',
        label: 'Phone',
        durationFrames: 4 * fps,
        device: prev ? structuredClone(prev.device) : { kind: 'placeholder' },
        entrance: prev
          ? structuredClone(prev.entrance)
          : { direction: 'bottom', startFrame: 0, durationFrames: Math.round(fps * 0.83), easing: 'easeOutQuint' },
        layout: prev ? structuredClone(prev.layout) : {},
        screen: [{ kind: 'placeholder', atFrame: 0, title: 'PLACEHOLDER — approved screen capture needed' }],
        screenStartFrame: prev?.screenStartFrame ?? fps,
        background: prev ? structuredClone(prev.background) : { kind: 'transparent' },
        contactShadow: prev?.contactShadow ?? false,
      };
      return { beat };
    }
    case 'scene': {
      const prev = last(project, 'scene');
      let conversation: Conversation | undefined;
      let conversationId = conversationHint && project.conversations.some((c) => c.id === conversationHint) ? conversationHint : undefined;
      if (!conversationId) {
        conversation = makeConversation(project, 'agent-agent');
        conversationId = conversation.id;
      }
      const plate = prev?.plate ?? project.assets.find((a) => a.kind === 'video')?.id;
      const beat: SceneBeat = {
        id: newId('beat'),
        type: 'scene',
        label: 'Scene',
        durationFrames: 7 * fps,
        plate,
        plateTrimInFrame: prev?.plateTrimInFrame,
        plateLayout: prev ? structuredClone(prev.plateLayout) : {},
        conversation: conversationId,
        conversationStart: 0,
        speakerLabels: prev?.speakerLabels ?? true,
        speakerAvatars: prev?.speakerAvatars ?? true,
        characterZones: prev ? structuredClone(prev.characterZones) : [],
      };
      if (beat.plateTrimInFrame === undefined) delete beat.plateTrimInFrame;
      if (beat.plate === undefined) delete beat.plate;
      return { beat, conversation };
    }
    case 'card': {
      const prev = last(project, 'card');
      const beat: CardBeat = {
        id: newId('beat'),
        type: 'card',
        label: 'End card',
        durationFrames: 2 * fps,
        text: 'Your line here',
        background: prev?.background ?? '#FFFFFF',
        color: prev?.color ?? '#111112',
        fadeInFrames: prev?.fadeInFrames ?? 8,
      };
      return { beat };
    }
    default: {
      const never: never = type;
      throw new Error(`Unknown beat type ${String(never)}`);
    }
  }
}

export function duplicateBeat(project: Project, beat: Beat, id = newId('beat')): Beat {
  const copy = structuredClone(beat);
  copy.id = id;
  copy.label = `${beatName(beat)} copy`;
  copyBeatStrings(project, beat.id, copy.id);
  return copy;
}

/**
 * Razor cut: splits a beat at beat-relative `cut` (strictly inside it) into two clips that play exactly like the
 * original. The second clip has no entrance or fade and keeps every clock running (screen clock, plate trim, cue
 * offset), so it can be reframed for an instant cut to a closer view. Returns the second clip, inserted after the
 * first, or null when `cut` isn't inside the beat.
 */
export function splitBeat(project: Project, beatId: string, cut: number, newBeatId = newId('beat')): Beat | null {
  const index = project.beats.findIndex((b) => b.id === beatId);
  const beat = project.beats[index];
  if (!beat || !Number.isInteger(cut) || cut <= 0 || cut >= beat.durationFrames) return null;
  const second = structuredClone(beat);
  second.id = newBeatId;
  second.durationFrames = beat.durationFrames - cut;
  beat.durationFrames = cut;

  switch (beat.type) {
    case 'phone': {
      const b2 = second as PhoneBeat;
      const states = b2.screen;
      const active = activeScreenIndex(states, cut);
      const keep1 = states.map((s, i) => ({ s, i })).filter(({ s }) => s.atFrame < cut);
      const keep2 = states
        .map((s, i) => ({ s: { ...s, atFrame: i === active ? 0 : s.atFrame - cut }, i }))
        .filter(({ s, i }) => i === active || states[i].atFrame > cut)
        .sort((a, z) => a.s.atFrame - z.s.atFrame || a.i - z.i);
      copyScreenStrings(project, beat.id, b2.id, (old) => {
        const at = keep2.findIndex((k) => k.i === old);
        return at < 0 ? null : at;
      });
      remapScreenStrings(project, beat.id, (old) => {
        const at = keep1.findIndex((k) => k.i === old);
        return at < 0 ? null : at;
      });
      beat.screen = keep1.map((k) => k.s);
      b2.screen = keep2.map((k) => k.s);

      delete beat.exit;
      b2.entrance = { ...b2.entrance, direction: 'none', startFrame: 0, durationFrames: 0 };
      b2.screenStartFrame -= cut;
      if (b2.exit) {
        const start = b2.exit.startFrame - cut;
        b2.exit = start >= 0 ? { ...b2.exit, startFrame: start } : { ...b2.exit, startFrame: 0, durationFrames: Math.max(0, b2.exit.durationFrames + start) };
      }

      const punch = b2.punchIn;
      if (punch) {
        if (punch.startFrame >= cut) {
          delete beat.punchIn;
          b2.punchIn = { ...punch, startFrame: punch.startFrame - cut };
        } else {
          // already zooming (or zoomed) at the cut: clip 2 carries on from there
          b2.punchIn = { ...punch, startFrame: 0, durationFrames: Math.max(0, punch.startFrame + punch.durationFrames - cut) };
        }
      }
      break;
    }
    case 'scene': {
      const b2 = second as SceneBeat;
      b2.conversationStart = (beat.conversationStart ?? 0) - cut;
      if (project.assets.find((a) => a.id === beat.plate)?.kind === 'video') b2.plateTrimInFrame = (beat.plateTrimInFrame ?? 0) + cut;
      break;
    }
    case 'card': {
      const b2 = second as CardBeat;
      b2.fadeInFrames = 0;
      if (project.assets.find((a) => a.id === beat.plate)?.kind === 'video') {
        b2.plateTrimInFrame = (beat.plateTrimInFrame ?? 0) + cut;
      }
      copyBeatStrings(project, beat.id, second.id);
      break;
    }
    default: {
      const never: never = beat;
      throw new Error(`Unknown beat type: ${JSON.stringify(never)}`);
    }
  }
  project.beats.splice(index + 1, 0, second);
  return second;
}

export function makeScreenState(kind: ScreenState['kind'], project: Project, atFrame: number): ScreenState {
  switch (kind) {
    case 'image':
      return { kind: 'image', atFrame, asset: project.assets.find((a) => a.kind === 'image')?.id ?? '', fit: 'cover' };
    case 'video':
      return { kind: 'video', atFrame, asset: project.assets.find((a) => a.kind === 'video')?.id ?? '' };
    case 'thread':
      return { kind: 'thread', atFrame, conversation: project.conversations[0]?.id ?? '', template: 'conversationHistory' };
    case 'space':
      return { kind: 'space', atFrame, template: 'sharedSpace', animate: true };
    case 'placeholder':
      return { kind: 'placeholder', atFrame, title: 'PLACEHOLDER — approved screen capture needed' };
    default: {
      const never: never = kind;
      throw new Error(`Unknown screen kind ${String(never)}`);
    }
  }
}

// ---------- which beats display which conversation ----------

export interface ConversationDisplay {
  beat: Beat;
  beatIndex: number;
  conversationId: string;
  /** beat-relative frame where the conversation's frame 0 lands */
  offset: number;
  kind: 'scene' | 'thread';
  stateIndex?: number;
}

export function conversationDisplays(project: Project): ConversationDisplay[] {
  const out: ConversationDisplay[] = [];
  project.beats.forEach((beat, beatIndex) => {
    if (beat.type === 'scene') {
      out.push({ beat, beatIndex, conversationId: beat.conversation, offset: beat.conversationStart ?? 0, kind: 'scene' });
    } else if (beat.type === 'phone') {
      beat.screen.forEach((s, stateIndex) => {
        if (s.kind === 'thread') {
          out.push({
            beat,
            beatIndex,
            conversationId: s.conversation,
            offset: beat.screenStartFrame + (s.conversationStart ?? 0),
            kind: 'thread',
            stateIndex,
          });
        }
      });
    }
  });
  return out;
}

/** The display to use for a conversation: the preferred beat if it shows it, else the first enabled one. */
export function findDisplay(project: Project, conversationId: string, preferBeatId?: string): ConversationDisplay | undefined {
  const all = conversationDisplays(project).filter((d) => d.conversationId === conversationId);
  return (
    all.find((d) => d.beat.id === preferBeatId) ?? all.find((d) => d.beat.enabled !== false) ?? all[0]
  );
}

export function beatConversationId(beat: Beat | undefined): string | undefined {
  if (!beat) return undefined;
  if (beat.type === 'scene') return beat.conversation;
  if (beat.type === 'phone') return beat.screen.find((s): s is Extract<ScreenState, { kind: 'thread' }> => s.kind === 'thread')?.conversation;
  return undefined;
}
