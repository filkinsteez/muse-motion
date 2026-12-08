import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../src/engine/schema';
import { generateWeaveBeatSheet, type ClosingPose } from './beatSheet';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BEAT_SKILL = path.join(REPO_ROOT, 'handoff', 'Muse Network Beat By Beat Weavy Skill.md');
const QUIET_SKILL = path.join(REPO_ROOT, 'handoff', 'Muse Network Weavy Skill.md');
const FRIENDS_SHEET = path.join(REPO_ROOT, 'handoff', 'beat-sheets', 'friends-skitrip.md');

const LAUNCH_STORIES = [
  { video: 'parents', scene: 'pickup', pair: 'plushduo', pose: 'hug' },
  { video: 'friends', scene: 'skitrip', pair: 'skiduo', pose: 'celebrate' },
  { video: 'smb', scene: 'invoices', pair: 'shopduo', pose: 'smile' },
] as const;

const ERIC_MOTION_RULES = [
  'Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all.',
  'Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers.',
  'Seamless pure white background and soft studio light throughout. No text.',
];

const HUG_STILL =
  "They lean in warmly together in a friendly side hug, each with one stubby mitten arm wrapped around the other's shoulders, with happy squinting smiles and rosy cheeks.";
const HUG_ACTION = 'both squeeze into a warmer side hug and sway gently together with happy squinting smiles';

function sceneProject() {
  const color = { bubbleFill: '#ECECEE', bubbleText: '#2A2A2A', label: '#3E5A8C' };
  return parseProject({
    schemaVersion: 1,
    id: 'closing-shot-check',
    name: 'Closing shot check',
    revision: 1,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    fps: 24,
    formats: ['16x9'],
    defaultLocale: 'en-US',
    locales: { 'en-US': { text: {}, timing: {}, participants: {}, strings: {} } },
    readingSpeed: { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 },
    participants: [
      { id: 'muse-a', kind: 'agent', displayName: 'Jollybot', ownerLabel: 'Your Muse', color, sceneAnchors: {} },
      { id: 'muse-b', kind: 'agent', displayName: 'Nomos', ownerLabel: 'Their Muse', color, sceneAnchors: {} },
    ],
    assets: [],
    conversations: [
      {
        id: 'scene',
        variant: 'agent-agent',
        participants: ['muse-a', 'muse-b'],
        lines: [
          { id: 'l1', speaker: 'muse-a', text: 'Ask', inFrame: 5 },
          { id: 'l2', speaker: 'muse-b', text: 'Answer', inFrame: 55 },
          { id: 'l3', speaker: 'muse-a', text: 'Close', inFrame: 103 },
        ],
      },
    ],
    beats: [{ id: 'agents-scene', type: 'scene', durationFrames: 168, plateLayout: {}, conversation: 'scene', characterZones: [] }],
  });
}

function codeBlocks(markdown: string): string[] {
  return markdown.split('```').filter((_, i) => i % 2 === 1).map((block) => block.trim());
}

describe('Weave beat sheet: standing-together closing shot', () => {
  const project = sceneProject();

  it('defaults the pose by pair, honors closingPose, and ignores unknown poses', () => {
    for (const story of LAUNCH_STORIES) {
      expect(generateWeaveBeatSheet(project, story).closing.pose).toBe(story.pose);
    }
    expect(generateWeaveBeatSheet(project, { pair: 'newduo' }).closing.pose).toBe('smile');
    for (const pose of ['hug', 'smile', 'celebrate'] as ClosingPose[]) {
      expect(generateWeaveBeatSheet(project, { pair: 'skiduo', closingPose: pose }).closing.pose).toBe(pose);
    }
    expect(generateWeaveBeatSheet(project, { pair: 'skiduo', closingPose: 'wave' as ClosingPose }).closing.pose).toBe('celebrate');
  });

  it('names the closing files and times the take for the tool', () => {
    const exported = generateWeaveBeatSheet(project, { video: 'parents', scene: 'pickup', pair: 'plushduo' });
    expect(exported.closing.id).toBe('mn_parents_closing_plushduo_v01');
    expect(exported.closing.suggestedFilenames).toEqual({
      still: 'mn_parents_closing_plushduo_v01_still.png',
      draft480p: 'mn_parents_closing_plushduo_v01_480p.mov',
      finish1080p: 'mn_parents_closing_plushduo_v01_1080p.mov',
    });
    expect(exported.closing.recommendedPlateTrimInFrame).toBe(24);
    expect(exported.closing.recommendedBeatFrames).toBe(96);
    expect(exported.beatSheet.closing).toEqual({
      shot: 'standing-together',
      id: 'mn_parents_closing_plushduo_v01',
      pose: 'hug',
      handle: { sec: 1, frames: 24 },
      duration: { sec: 5, frames: 120 },
      action: { sec: 1.2, frame: 29 },
      hold: { sec: 3.5, frame: 84 },
    });
    expect(generateWeaveBeatSheet(project, { video: 'smb', pair: 'shopduo', version: 2 }).closing.id).toBe('mn_smb_closing_shopduo_v02');

    expect(exported.markdown).toContain(
      '> Closing: mn_parents_closing_plushduo_v01, standing together (hug). A separate 5 s take (120 frames) with the same 1.0 s handle, not timed to bubbles.',
    );
    expect(exported.markdown).toContain('"shot": "standing-together"');
    // The scene's own motion prompt is unchanged by the closing shot.
    expect(exported.seedancePrompt.startsWith('The two characters work diligently:')).toBe(true);
  });

  it('keeps the props out and the Weave rules verbatim', () => {
    for (const story of LAUNCH_STORIES) {
      const { stillPrompt, motionPrompt } = generateWeaveBeatSheet(project, story).closing;
      expect(stillPrompt).toContain('with no table, no chairs, no laptop and no other props.');
      expect(stillPrompt).toContain('Jolly from the character sheet in image 2');
      expect(stillPrompt).toContain('no fingers, no thumbs, no claws, no separated digits of any kind.');
      expect(stillPrompt).not.toMatch(/mug|notepad|books|plant|keyboard/);
      for (const rule of ERIC_MOTION_RULES) expect(motionPrompt).toContain(rule);
      expect(motionPrompt).toContain('The clip runs 5 seconds.');
      expect(motionPrompt).toContain('For the first 1.0 second both hold the exact poses of the reference image');
      expect(motionPrompt).toContain('At 1.2 seconds, ');
      expect(motionPrompt).toContain('From 3.5 seconds to the end, both settle into a warm, held smile and hold still');
      expect(motionPrompt).toContain('Sound: soft room tone only, with no voices, speech or music.');
      expect(motionPrompt).not.toMatch(/diligently|laptop|notepad|keyboard/);
    }
  });

  it('matches the ready-to-paste closing prompts in the handoff docs word for word', () => {
    const beatSkill = codeBlocks(readFileSync(BEAT_SKILL, 'utf8'));
    const quietSkill = codeBlocks(readFileSync(QUIET_SKILL, 'utf8'));
    const friendsSheet = codeBlocks(readFileSync(FRIENDS_SHEET, 'utf8'));

    for (const story of LAUNCH_STORIES) {
      const { stillPrompt, motionPrompt } = generateWeaveBeatSheet(project, story).closing;
      expect(beatSkill).toContain(stillPrompt);
      expect(beatSkill).toContain(motionPrompt);
    }
    const ski = generateWeaveBeatSheet(project, LAUNCH_STORIES[1]).closing;
    expect(friendsSheet).toContain(ski.stillPrompt);
    expect(friendsSheet).toContain(ski.motionPrompt);

    const template = generateWeaveBeatSheet(project, {
      pair: 'templatecheck',
      closingPose: 'hug',
      cast: { left: { look: 'Jolly wearing [outfit]' }, right: { look: 'Jolly wearing [outfit]' } },
    }).closing;
    const stillTemplate = template.stillPrompt.replace(HUG_STILL, '[Pose sentence.]');
    const motionTemplate = template.motionPrompt.replace(HUG_ACTION, '[closing action]');
    for (const doc of [beatSkill, quietSkill]) {
      expect(doc).toContain(stillTemplate);
      expect(doc).toContain(motionTemplate);
    }
  });
});
