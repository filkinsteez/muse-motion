import { describe, expect, it } from 'vitest';
import type { Participant } from '../../engine/schema';
import { matchSpeaker, parseScript } from './script';

const p = (id: string, displayName: string, ownerLabel: string, kind: Participant['kind'] = 'agent'): Participant => ({
  id,
  kind,
  displayName,
  ownerLabel,
  color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' },
  sceneAnchors: {},
});

const jolly = p('muse-a', 'Jollybot', 'Your Muse');
const nomos = p('muse-b', 'Nomos', "Dan's Muse");
const maya = p('you', 'Maya', 'You', 'user');

describe('matchSpeaker', () => {
  it('matches display name, owner label and id, ignoring case and curly quotes', () => {
    expect(matchSpeaker('jollybot', [jolly, nomos])).toBe('muse-a');
    expect(matchSpeaker('Dan’s Muse', [jolly, nomos])).toBe('muse-b');
    expect(matchSpeaker('muse-b', [jolly, nomos])).toBe('muse-b');
    expect(matchSpeaker('You', [jolly, maya])).toBe('you');
  });

  it('maps single letters by participant order', () => {
    expect(matchSpeaker('A', [nomos, jolly])).toBe('muse-b');
    expect(matchSpeaker('b', [nomos, jolly])).toBe('muse-a');
    expect(matchSpeaker('C', [nomos, jolly])).toBeNull();
  });
});

describe('parseScript', () => {
  it('parses tagged lines with mixed name styles', () => {
    const r = parseScript(`Jollybot: Can Dan cover Thursday's 1:30 pickup?\nB: Yes, Dan can do it.\n\n- Your Muse: Done. Dan's on pickup.`, [jolly, nomos]);
    expect(r.rows.map((x) => [x.speaker, x.text])).toEqual([
      ['muse-a', "Can Dan cover Thursday's 1:30 pickup?"],
      ['muse-b', 'Yes, Dan can do it.'],
      ['muse-a', "Done. Dan's on pickup."],
    ]);
    expect(r.unknownNames).toEqual([]);
  });

  it('treats untagged lines (even with a time like 1:30) as continuations', () => {
    const r = parseScript(`A: First line\nmeet at 1:30 by the gate\nB: Second`, [jolly, nomos]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].text).toBe('First line\nmeet at 1:30 by the gate');
  });

  it('alternates speakers when nothing is tagged', () => {
    const r = parseScript(`“Can Dan cover?”\nYes, Dan can do it.\nDone.`, [jolly, nomos, maya], 2);
    expect(r.rows.map((x) => x.speaker)).toEqual(['muse-a', 'muse-b', 'muse-a']);
    expect(r.rows[0].text).toBe('Can Dan cover?');
  });

  it('reports unknown names and supports full-width colons', () => {
    const r = parseScript(`ジョリー：了解です。\nNomos： はい`, [jolly, nomos]);
    expect(r.unknownNames).toEqual(['ジョリー']);
    expect(r.rows[0]).toMatchObject({ name: 'ジョリー', speaker: null, text: '了解です。' });
    expect(r.rows[1]).toMatchObject({ speaker: 'muse-b', text: 'はい' });
  });
});
