/**
 * Weave Beat By Beat exporter implementing sections 5, 6, 7, 8, 9, and 10 of
 * `handoff/Muse Network Beat By Beat Weavy Skill.md`.
 */
import type { Frame, Locale, Project, SceneBeat } from '../src/engine/schema.js';
import { resolveLines, resolveParticipant } from '../src/engine/timeline.js';
import { participantHome, resolveCharacterZones, sceneSpeakers } from '../src/engine/zones.js';

export type EndingGesture = 'fist-bump' | 'heart-react' | 'none';
export type SeatSide = 'left' | 'right';
/** Standing-together closing shot pose (Weave Beat By Beat Skill section 10). */
export type ClosingPose = 'hug' | 'smile' | 'celebrate';

export interface BeatSheetCastMember {
  participant: string;
  label: string;
  look: string;
  action: string;
}

export interface BeatSheetLineBeat {
  id: string;
  type: 'line';
  cueFrame: Frame;
  frame: Frame;
  sec: number;
  speaker: SeatSide;
  text: string;
  reaction: string;
  listener: string;
}

export interface BeatSheetGestureBeat {
  id: string;
  type: 'gesture';
  gesture: Exclude<EndingGesture, 'none'>;
  cueFrame: Frame;
  frame: Frame;
  sec: number;
  speaker: 'both';
  reaction: string;
}

export interface BeatSheetHoldBeat {
  id: string;
  type: 'hold';
  cueFrame: Frame;
  frame: Frame;
  sec: number;
  speaker: 'both';
  reaction: string;
}

export type BeatSheetEntry = BeatSheetLineBeat | BeatSheetGestureBeat | BeatSheetHoldBeat;

/** The pair's standing-together closing shot: a separate 5 s take, not timed to bubbles. */
export interface BeatSheetClosing {
  shot: 'standing-together';
  id: string;
  pose: ClosingPose;
  handle: { sec: number; frames: Frame };
  duration: { sec: number; frames: Frame };
  action: { sec: number; frame: Frame };
  hold: { sec: number; frame: Frame };
}

export interface MuseBeatSheet {
  kind: 'muse-beat-sheet';
  version: 1;
  id: string;
  project: string;
  projectRevision: number;
  locale: Locale;
  video: string;
  scene: string;
  pair: string;
  fps: number;
  handle: { sec: number; frames: Frame };
  sceneLength: { sec: number; frames: Frame };
  duration: { sec: number; frames: Frame };
  cast: {
    left: BeatSheetCastMember;
    right: BeatSheetCastMember;
  };
  beats: BeatSheetEntry[];
  closing?: BeatSheetClosing;
}

export interface BeatSheetCastOverride {
  participant?: string;
  look?: string;
  action?: string;
}

export interface BeatSheetOptions {
  beatId?: string;
  locale?: Locale;
  video?: string;
  scene?: string;
  pair?: string;
  version?: number;
  cast?: {
    left?: BeatSheetCastOverride;
    right?: BeatSheetCastOverride;
  };
  reactions?: Record<string, { reaction?: string; listener?: string }>;
  endingGesture?: EndingGesture;
  durationSec?: number;
  /** Closing shot pose; defaults by pair (plushduo hug, skiduo celebrate, shopduo smile, else smile). */
  closingPose?: ClosingPose;
}

export interface WeaveClosingExport {
  id: string;
  pose: ClosingPose;
  suggestedFilenames: {
    still: string;
    draft480p: string;
    finish1080p: string;
  };
  recommendedPlateTrimInFrame: Frame;
  /** Length of the tool's closing scene beat: the clip minus its handle. */
  recommendedBeatFrames: Frame;
  /** GPT Image 2.5: image 1 = the pair's passing co-working swap, image 2 = the Jolly character sheet. */
  stillPrompt: string;
  /** Seedance 2.5 image-to-video, start image = the closing still. */
  motionPrompt: string;
}

export interface WeaveBeatSheetExport {
  id: string;
  beatId: string;
  suggestedFilenames: {
    draft480p: string;
    finish1080p: string;
  };
  recommendedPlateTrimInFrame: Frame;
  beatSheet: MuseBeatSheet;
  markdown: string;
  seedancePrompt: string;
  closing: WeaveClosingExport;
}

/** Standard two-Jolly outfit presets from Weave Beat By Beat Skill section 9. */
const PAIR_LOOK_PRESETS: Record<string, { left: string; right: string }> = {
  plushduo: {
    left: 'Jolly wearing a cool cropped denim jacket covered in colorful enamel pins and a backwards mint baseball cap',
    right: 'Jolly wearing chunky black retro sunglasses and a cozy oversized lavender hoodie',
  },
  skiduo: {
    left: 'Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf',
    right: 'Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top',
  },
  shopduo: {
    left: 'Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a backwards mint baseball cap and a tan canvas shop apron with a leather neck strap',
    right: 'Jolly wearing a crisp navy blazer over a white collared shirt and round tortoiseshell glasses',
  },
};

const DEFAULT_ACTIONS: Record<SeatSide, string> = {
  left: 'types on the laptop',
  right: 'writes in the notepad with the pen',
};

/** Closing shot timing from Weave Beat By Beat Skill section 10: 5 s clip, 1.0 s still handle, action at 1.2 s, held smile from 3.5 s. */
const CLOSING_DURATION_SEC = 5;
const CLOSING_ACTION_SEC = 1.2;
const CLOSING_HOLD_SEC = 3.5;

const PAIR_DEFAULT_CLOSING_POSE: Record<string, ClosingPose> = {
  plushduo: 'hug',
  skiduo: 'celebrate',
  shopduo: 'smile',
};
const FALLBACK_CLOSING_POSE: ClosingPose = 'smile';

interface ClosingPoseCopy {
  /** Pose sentence for the closing still prompt. */
  still: string;
  /** Action clause that follows "At 1.2 seconds, " in the closing motion prompt. */
  motion: string;
}

const CLOSING_POSE_COPY: Record<ClosingPose, ClosingPoseCopy> = {
  hug: {
    still:
      "They lean in warmly together in a friendly side hug, each with one stubby mitten arm wrapped around the other's shoulders, with happy squinting smiles and rosy cheeks.",
    motion: 'both squeeze into a warmer side hug and sway gently together with happy squinting smiles',
  },
  smile: {
    still:
      "They stand shoulder to shoulder facing the camera with warm, beaming smiles, the left Jolly resting one stubby mitten arm lightly around the right one's shoulders.",
    motion:
      'both turn slightly to smile warmly at the camera with a gentle happy bounce, and the right character gives a cheerful little wave with one mitten paw',
  },
  celebrate: {
    still:
      'They stand close together side by side with happy squinting smiles, each raising its near mitten paw at shoulder height, ready for a high-five.',
    motion: 'both meet their raised mitten paws in a cheerful high-five and give a happy little bounce on their stubby feet',
  },
};

/** Story-tailored closing copy for the launch pairs at their default pose; any other pose uses CLOSING_POSE_COPY. */
const PAIR_CLOSING_COPY: Record<string, Partial<Record<ClosingPose, ClosingPoseCopy>>> = {
  skiduo: {
    celebrate: {
      still:
        "They stand close together in an excited shoulder hug, each with one stubby mitten arm around the other's shoulders, beaming with happy squinting smiles.",
      motion:
        'both give two cheerful little bounces on their stubby feet and squeeze their excited shoulder hug a little tighter, with happy squinting smiles',
    },
  },
  shopduo: {
    smile: {
      still:
        "They stand proudly shoulder to shoulder facing the camera with warm, beaming smiles, the left Jolly resting one stubby mitten arm across the right one's shoulders.",
      motion:
        'the left character gives the right character a friendly pat on the shoulder with its mitten paw, and both turn slightly to smile proudly at the camera with a gentle happy bounce',
    },
  },
};

/** The two-styled-Jollys template's accessories sentence, word for word. */
const GENERIC_ACCESSORIES_SENTENCE =
  'Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; hats sit on top of the head and clothing wraps around the round body, never through it.';

/** Accessories sentences tailored in the pairs' own swap prompts; used only while the cast wears the preset looks. */
const PAIR_ACCESSORIES_SENTENCE: Record<string, string> = {
  plushduo:
    'Every accessory sits physically correctly on its wearer: the sunglasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; the cap sits on top of the head and the jacket and hoodie wrap around the round body, never through it.',
  skiduo:
    'Every accessory sits physically correctly on its wearer: ski goggles rest snugly around the charcoal knit beanie above the brow with their strap wrapping around the outside of the beanie and disappearing behind the head, never piercing or sinking into the head or face; beanies sit on top of the head and scarves and jackets wrap around the round body, never through it.',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function cleanWord(input: string, fallback: string): string {
  const cleaned = input.toLowerCase().replace(/[^a-z0-9]/g, '');
  return cleaned || fallback;
}

function trimTrailingPeriod(text: string): string {
  return text.trim().replace(/\.+$/, '');
}

function escapeTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function inferVideoSlug(projectId: string): string {
  const lower = projectId.toLowerCase();
  if (lower.startsWith('hero')) return 'hero';
  if (lower.includes('parent') || lower.includes('pickup')) return 'parents';
  if (lower.includes('friend') || lower.includes('ski')) return 'friends';
  if (lower.includes('smb') || lower.includes('work') || lower.includes('invoice') || lower.includes('shop')) return 'smb';
  const firstToken = lower.split(/[^a-z0-9]+/).find(Boolean);
  return cleanWord(firstToken ?? projectId, 'video');
}

function inferSceneSlug(beat: SceneBeat): string {
  const base = beat.conversation || beat.id;
  const lower = base.toLowerCase();
  if (lower.includes('pickup')) return 'pickup';
  if (lower.includes('ski')) return 'skitrip';
  if (lower.includes('invoice')) return 'invoices';
  return cleanWord(base, 'scene');
}

function inferPairSlug(video: string, scene: string): string {
  if (video === 'friends' || scene.includes('ski')) return 'skiduo';
  if (video === 'smb' || scene.includes('invoice') || scene.includes('shop')) return 'shopduo';
  return 'plushduo';
}

function pickSceneBeat(project: Project, beatId?: string): SceneBeat {
  if (beatId) {
    const found = project.beats.find((b) => b.id === beatId);
    if (!found) {
      const ids = project.beats.map((b) => b.id).join(', ') || '(none)';
      throw new Error(`Beat "${beatId}" not found in project "${project.id}". Available beats: ${ids}`);
    }
    if (found.type !== 'scene') {
      throw new Error(`Beat "${beatId}" is a "${found.type}" beat; beat sheet export requires a scene beat.`);
    }
    return found;
  }
  const scene =
    project.beats.find((b): b is SceneBeat => b.type === 'scene' && b.enabled !== false) ??
    project.beats.find((b): b is SceneBeat => b.type === 'scene');
  if (!scene) {
    throw new Error(`Project "${project.id}" has no scene beats to export a beat sheet from.`);
  }
  return scene;
}

/** Resolves which participant sits in the left chair vs the right chair as the camera sees it. */
function resolveSeats(
  project: Project,
  beat: SceneBeat,
  overrides?: BeatSheetOptions['cast'],
): { leftId: string; rightId: string } {
  const speakers = sceneSpeakers(project, beat);
  const candidates = [...speakers];
  for (const p of project.participants) {
    if (p.kind === 'agent' && !candidates.includes(p.id)) candidates.push(p.id);
  }
  for (const p of project.participants) {
    if (!candidates.includes(p.id)) candidates.push(p.id);
  }

  let inferredLeft: string | undefined;
  let inferredRight: string | undefined;

  // 1. Prefer characterZones x-centers on the plate (most direct camera-space signal).
  const zones = resolveCharacterZones(project, beat);
  if (zones.length > 0) {
    const sumX = new Map<string, { total: number; count: number }>();
    for (const z of zones) {
      const cx = z.x + z.width / 2;
      const entry = sumX.get(z.participant) ?? { total: 0, count: 0 };
      entry.total += cx;
      entry.count += 1;
      sumX.set(z.participant, entry);
    }
    const sorted = [...sumX.entries()]
      .map(([id, s]) => ({ id, x: s.total / s.count }))
      .sort((a, b) => a.x - b.x);
    if (sorted.length >= 2) {
      inferredLeft = sorted[0]!.id;
      inferredRight = sorted[sorted.length - 1]!.id;
    } else if (sorted.length === 1) {
      if (sorted[0]!.x <= 0.5) inferredLeft = sorted[0]!.id;
      else inferredRight = sorted[0]!.id;
    }
  }

  // 2. Fallback to participantHome (16x9 anchor / bubble align).
  if ((!inferredLeft || !inferredRight) && candidates.length >= 2) {
    const homes = candidates.slice(0, 2).map((id, idx) => {
      const participant = project.participants.find((p) => p.id === id);
      const x = participant ? participantHome(project, beat, participant, idx).x : idx === 0 ? 0.25 : 0.75;
      return { id, x };
    });
    homes.sort((a, b) => a.x - b.x);
    inferredLeft ??= homes[0]!.id;
    inferredRight ??= homes[1]!.id;
  }

  const leftId = overrides?.left?.participant || inferredLeft || candidates[0] || 'muse-a';
  const fallbackRight = candidates.find((id) => id !== leftId) || 'muse-b';
  const rightId = overrides?.right?.participant || (inferredRight && inferredRight !== leftId ? inferredRight : fallbackRight);
  return { leftId, rightId };
}

/** Rounds handle + scene + >=1 s tail up to a Seedance duration setting (5 s, 10 s, or whole seconds above 10). */
function computeSeedanceDurationSec(handleSec: number, sceneSec: number, explicit?: number): number {
  if (explicit !== undefined) return Math.max(1, Math.round(explicit));
  const minNeeded = Math.ceil(handleSec + sceneSec + 1.0 - 1e-6);
  if (minNeeded <= 5) return 5;
  if (minNeeded <= 10) return 10;
  return minNeeded;
}

function defaultLineReaction(index: number, total: number, speaker: SeatSide): string {
  const other: SeatSide = speaker === 'left' ? 'right' : 'left';
  if (index === 0) {
    return `turns to the ${other} character and asks a question, lifting one mitten paw in a small explaining gesture`;
  }
  if (index === total - 1 && total >= 2) {
    return 'squints happily, bounces once in its chair and turns back to its work';
  }
  return `looks up at the ${other} character, nods and lifts one mitten paw as it answers`;
}

function buildBeatMotionPrompt(sheet: MuseBeatSheet): string {
  const sentences: string[] = [];
  for (const entry of sheet.beats) {
    const secLabel = entry.sec.toFixed(1);
    if (entry.type === 'line') {
      const other: SeatSide = entry.speaker === 'left' ? 'right' : 'left';
      sentences.push(
        `At ${secLabel} seconds, the ${entry.speaker} character ${trimTrailingPeriod(entry.reaction)}, while the ${other} character ${trimTrailingPeriod(entry.listener)}.`,
      );
    } else if (entry.type === 'gesture') {
      sentences.push(`At ${secLabel} seconds, ${trimTrailingPeriod(entry.reaction)}.`);
    } else {
      sentences.push(`From ${secLabel} seconds to the end, ${trimTrailingPeriod(entry.reaction)}.`);
    }
  }

  const beatBlock = sentences.length > 0 ? ` ${sentences.join(' ')}` : '';
  return (
    `The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. ` +
    `The clip runs ${sheet.duration.sec} seconds. ` +
    `For the first ${sheet.handle.sec.toFixed(1)} second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly.` +
    `${beatBlock} ` +
    `They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. ` +
    `Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. ` +
    `Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. ` +
    `Seamless pure white background and soft studio light throughout. No text. ` +
    `Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.`
  );
}

function closingCopyFor(pair: string, pose: ClosingPose): ClosingPoseCopy {
  return PAIR_CLOSING_COPY[pair]?.[pose] ?? CLOSING_POSE_COPY[pose];
}

function closingAccessoriesFor(pair: string, cast: MuseBeatSheet['cast']): string {
  const preset = PAIR_LOOK_PRESETS[pair];
  const wearsPresetLooks = !!preset && cast.left.look === preset.left && cast.right.look === preset.right;
  return (wearsPresetLooks ? PAIR_ACCESSORIES_SENTENCE[pair] : undefined) ?? GENERIC_ACCESSORIES_SENTENCE;
}

function buildClosingStillPrompt(cast: MuseBeatSheet['cast'], copy: ClosingPoseCopy, accessories: string): string {
  return (
    `Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. ` +
    `Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop and no other props. ` +
    `They are two copies of Jolly from the character sheet in image 2: a chubby, rounded fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, small black dot eyes, a tiny smile, rosy pink cheeks, short stubby furry arms and short stubby legs. ` +
    `Match the sheet exactly in face, fur, colors and proportions. ` +
    `Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. ` +
    `On the left stands ${trimTrailingPeriod(cast.left.look)}; on the right stands ${trimTrailingPeriod(cast.right.look)}; every outfit and accessory is exactly as in image 1. ` +
    `${copy.still} ` +
    `Show them full body, from the tops of their heads to their stubby feet, standing close together side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. ` +
    `Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. ` +
    `${accessories} ` +
    `Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. ` +
    `Both faces clearly visible, nothing cropped, no added text, logos or watermarks.`
  );
}

function buildClosingMotionPrompt(closing: BeatSheetClosing, copy: ClosingPoseCopy): string {
  return (
    `The two characters stand together on seamless pure white. ` +
    `The clip runs ${closing.duration.sec} seconds. ` +
    `For the first ${closing.handle.sec.toFixed(1)} second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. ` +
    `At ${closing.action.sec.toFixed(1)} seconds, ${trimTrailingPeriod(copy.motion)}. ` +
    `From ${closing.hold.sec.toFixed(1)} seconds to the end, both settle into a warm, held smile and hold still, standing close together. ` +
    `They stay standing in place side by side, and their mouths stay small closed smiles. ` +
    `Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. ` +
    `Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. ` +
    `Seamless pure white background and soft studio light throughout. No text. ` +
    `Sound: soft room tone only, with no voices, speech or music.`
  );
}

function buildMarkdown(sheet: MuseBeatSheet): string {
  const header = [
    `> **Beat sheet ${sheet.id}**: ${sheet.video} / ${sheet.scene} / ${sheet.pair}. Project ${sheet.project}, revision ${sheet.projectRevision}, ${sheet.locale}.`,
    `> ${sheet.fps} fps. Handle ${sheet.handle.sec.toFixed(1)} s (${sheet.handle.frames} frames), trimmed by the tool. Scene ${sheet.sceneLength.sec.toFixed(1)} s (${sheet.sceneLength.frames} frames). Duration ${sheet.duration.sec} s (${sheet.duration.frames} frames), set on the node.`,
    `> Left: ${sheet.cast.left.label}. ${sheet.cast.left.look}; ${sheet.cast.left.action}.`,
    `> Right: ${sheet.cast.right.label}. ${sheet.cast.right.look}; ${sheet.cast.right.action}.`,
    ...(sheet.closing
      ? [
          `> Closing: ${sheet.closing.id}, standing together (${sheet.closing.pose}). A separate ${sheet.closing.duration.sec} s take (${sheet.closing.duration.frames} frames) with the same ${sheet.closing.handle.sec.toFixed(1)} s handle, not timed to bubbles.`,
        ]
      : []),
  ].join('\n');

  const rows = [
    '| Clip time | Frame | Cue | Who | Bubble, never rendered | Reaction | Meanwhile |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...sheet.beats.map((entry) => {
      const bubble =
        entry.type === 'line'
          ? entry.text
          : entry.type === 'gesture'
            ? entry.gesture.replace('-', ' ')
            : 'hold';
      const meanwhile = entry.type === 'line' ? entry.listener : '';
      return `| ${entry.sec.toFixed(2)} s | ${entry.frame} | ${entry.cueFrame} | ${entry.speaker} | ${escapeTableCell(bubble)} | ${escapeTableCell(entry.reaction)} | ${escapeTableCell(meanwhile)} |`;
    }),
  ].join('\n');

  return `${header}\n\n${rows}\n\n\`\`\`json\n${JSON.stringify(sheet, null, 2)}\n\`\`\``;
}

export function generateWeaveBeatSheet(project: Project, opts: BeatSheetOptions = {}): WeaveBeatSheetExport {
  const beat = pickSceneBeat(project, opts.beatId);
  const locale = opts.locale ?? project.defaultLocale;
  const fps = project.fps;

  const video = cleanWord(opts.video ?? inferVideoSlug(project.id), 'video');
  const scene = cleanWord(opts.scene ?? inferSceneSlug(beat), 'scene');
  const pair = cleanWord(opts.pair ?? inferPairSlug(video, scene), 'plushduo');
  const versionNum = Math.max(1, Math.min(99, Math.round(opts.version ?? 1)));
  const vv = String(versionNum).padStart(2, '0');
  const id = `mn_${video}_${scene}_beats_v${vv}`;

  const handleFrames = fps;
  const handleSec = 1.0;
  const sceneFrames = beat.durationFrames;
  const sceneSec = round2(sceneFrames / fps);
  const durationSec = computeSeedanceDurationSec(handleSec, sceneSec, opts.durationSec);
  const durationFrames = durationSec * fps;

  const { leftId, rightId } = resolveSeats(project, beat, opts.cast);
  const leftParticipant = resolveParticipant(project, leftId, locale);
  const rightParticipant = resolveParticipant(project, rightId, locale);
  const preset = PAIR_LOOK_PRESETS[pair];

  const cast: MuseBeatSheet['cast'] = {
    left: {
      participant: leftId,
      label: leftParticipant.ownerLabel || leftParticipant.displayName || leftId,
      look: opts.cast?.left?.look?.trim() || preset?.left || `${leftParticipant.displayName || leftId} (${leftParticipant.ownerLabel || 'left character'})`,
      action: opts.cast?.left?.action?.trim() || DEFAULT_ACTIONS.left,
    },
    right: {
      participant: rightId,
      label: rightParticipant.ownerLabel || rightParticipant.displayName || rightId,
      look: opts.cast?.right?.look?.trim() || preset?.right || `${rightParticipant.displayName || rightId} (${rightParticipant.ownerLabel || 'right character'})`,
      action: opts.cast?.right?.action?.trim() || DEFAULT_ACTIONS.right,
    },
  };

  const resolvedLines = resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames).filter((l) =>
    l.text.trim().length > 0,
  );

  const beats: BeatSheetEntry[] = resolvedLines.map((line, index) => {
    const speaker: SeatSide =
      line.speaker.id === leftId ? 'left' : line.speaker.id === rightId ? 'right' : index % 2 === 0 ? 'left' : 'right';
    const cueFrame = line.inFrame;
    const frame = cueFrame + handleFrames;
    const sec = round2(frame / fps);
    const custom = opts.reactions?.[line.id];
    const reaction = custom?.reaction?.trim() || defaultLineReaction(index, resolvedLines.length, speaker);
    const listener = custom?.listener?.trim() || 'watches and listens';
    return {
      id: line.id,
      type: 'line',
      cueFrame,
      frame,
      sec,
      speaker,
      text: line.text,
      reaction,
      listener,
    };
  });

  const endingGesture: EndingGesture = opts.endingGesture ?? 'fist-bump';
  const lastLineCue = beats.length > 0 ? beats[beats.length - 1]!.cueFrame : 0;
  const afterLastCue = lastLineCue + Math.round(1.2 * fps);

  if (endingGesture !== 'none') {
    const gestureFrame = afterLastCue + handleFrames;
    const gestureSec = round2(gestureFrame / fps);
    const gestureReaction =
      endingGesture === 'fist-bump'
        ? `both lean over the middle of the table and bump their rounded mitten paws together, touching at ${(gestureSec + 0.5).toFixed(1)} seconds, then sit back`
        : 'the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes';
    beats.push({
      id: 'ending',
      type: 'gesture',
      gesture: endingGesture,
      cueFrame: afterLastCue,
      frame: gestureFrame,
      sec: gestureSec,
      speaker: 'both',
      reaction: gestureReaction,
    });

    const holdCue = afterLastCue + fps;
    const holdFrame = holdCue + handleFrames;
    beats.push({
      id: 'settle',
      type: 'hold',
      cueFrame: holdCue,
      frame: holdFrame,
      sec: round2(holdFrame / fps),
      speaker: 'both',
      reaction: 'both settle back into their work and hold still',
    });
  } else {
    const holdFrame = afterLastCue + handleFrames;
    beats.push({
      id: 'settle',
      type: 'hold',
      cueFrame: afterLastCue,
      frame: holdFrame,
      sec: round2(holdFrame / fps),
      speaker: 'both',
      reaction: 'both settle back into their work and hold still',
    });
  }

  const requestedPose = opts.closingPose && opts.closingPose in CLOSING_POSE_COPY ? opts.closingPose : undefined;
  const closingPose: ClosingPose = requestedPose ?? PAIR_DEFAULT_CLOSING_POSE[pair] ?? FALLBACK_CLOSING_POSE;
  const closingBase = `mn_${video}_closing_${pair}_v${vv}`;
  const closing: BeatSheetClosing = {
    shot: 'standing-together',
    id: closingBase,
    pose: closingPose,
    handle: { sec: handleSec, frames: handleFrames },
    duration: { sec: CLOSING_DURATION_SEC, frames: CLOSING_DURATION_SEC * fps },
    action: { sec: CLOSING_ACTION_SEC, frame: Math.round(CLOSING_ACTION_SEC * fps) },
    hold: { sec: CLOSING_HOLD_SEC, frame: Math.round(CLOSING_HOLD_SEC * fps) },
  };
  const closingCopy = closingCopyFor(pair, closingPose);

  const beatSheet: MuseBeatSheet = {
    kind: 'muse-beat-sheet',
    version: 1,
    id,
    project: project.id,
    projectRevision: project.revision,
    locale,
    video,
    scene,
    pair,
    fps,
    handle: { sec: handleSec, frames: handleFrames },
    sceneLength: { sec: sceneSec, frames: sceneFrames },
    duration: { sec: durationSec, frames: durationFrames },
    cast,
    beats,
    closing,
  };

  const baseName = `mn_${video}_${scene}_${pair}_v${vv}`;
  return {
    id,
    beatId: beat.id,
    suggestedFilenames: {
      draft480p: `${baseName}_480p.mov`,
      finish1080p: `${baseName}_1080p.mov`,
    },
    recommendedPlateTrimInFrame: handleFrames,
    beatSheet,
    markdown: buildMarkdown(beatSheet),
    seedancePrompt: buildBeatMotionPrompt(beatSheet),
    closing: {
      id: closingBase,
      pose: closingPose,
      suggestedFilenames: {
        still: `${closingBase}_still.png`,
        draft480p: `${closingBase}_480p.mov`,
        finish1080p: `${closingBase}_1080p.mov`,
      },
      recommendedPlateTrimInFrame: handleFrames,
      recommendedBeatFrames: closing.duration.frames - handleFrames,
      stillPrompt: buildClosingStillPrompt(cast, closingCopy, closingAccessoriesFor(pair, cast)),
      motionPrompt: buildClosingMotionPrompt(closing, closingCopy),
    },
  };
}
