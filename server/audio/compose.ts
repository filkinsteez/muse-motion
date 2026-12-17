import { hash01 } from '../../src/engine/easing';
import type { Cues } from './cues';

export type Voice = 'keys' | 'bass' | 'kick' | 'brush' | 'shaker' | 'pop';
export interface Note {
  voice: Voice;
  time: number;
  midi: number;
  duration: number;
  level: number;
  pan: number;
  seed: number;
}

export interface Score {
  preset: string;
  seed: string;
  bpm: number;
  tonic: number;
  duration: number;
  notes: Note[];
}

// A two-bar vamp. Only the middle voice moves between D and Gmaj7.
// The bass supplies the root so the keys stay clear of the kick.
const home = { root: -12, keys: [4, 7, 12] };
const lift = { root: -7, keys: [4, 9, 12] };

function palette(seed: string) {
  // At 103 bpm ten bars land within two frames of the School Pickup wordmark.
  if (seed === 'parents-school-pickup') return { bpm: 103, tonic: 50, pickup: -10 };
  return {
    bpm: [98, 100, 104][Math.floor(hash01(seed + 'pace') * 3)],
    tonic: [48, 50, 52, 53][Math.floor(hash01(seed + 'key') * 4)],
    pickup: hash01(seed + 'walk') < 0.5 ? -10 : -5,
  };
}

export function compose(seed: string, cues: Cues, fps: number, frames: number): Score {
  const { bpm, tonic, pickup } = palette(seed);
  const pulse = 60 / bpm;
  const duration = frames / fps;
  const last = cues.sections.at(-1);
  const logo = last?.role === 'wordmark' && last.end === frames ? last : undefined;
  const target = logo ? logo.reveal / fps : duration - Math.min(1.4, duration / 3);
  // Finish on the closest pulse, leaving enough room to hear the chord decay.
  const latest = Math.floor((duration - Math.min(0.8, duration / 2)) / pulse);
  const finish = Math.min(Math.round(target / pulse), latest);
  const notes: Note[] = [];

  // All players share the same beat. Dynamics and articulation carry the feel.
  function play(voice: Voice, beat: number, pitch: number, beats: number, level: number, pan = 0) {
    const length = beat < finish ? Math.min(beats, finish - beat - 0.08) : beats;
    if (length <= 0 || beat > finish) return;
    const color = hash01([seed, voice, beat, pitch].join(':'));
    notes.push({
      voice, time: beat * pulse, midi: tonic + pitch, duration: length * pulse,
      level: level * (0.97 + color * 0.06), pan, seed: color,
    });
  }

  function keys(beat: number, chord: typeof home, length: number, level: number) {
    chord.keys.forEach((pitch, i) => play('keys', beat, pitch, length, level, (i - 1) * 0.21));
  }

  for (let beat = 0; beat < finish; beat++) {
    const bar = Math.floor(beat / 4);
    const slot = beat % 4;
    const chord = bar % 2 ? lift : home;
    const frame = beat * pulse * fps;
    const role = cues.sections.find(s => frame >= s.start && frame < s.end)?.role;
    const full = role === 'dialogue';
    const sparse = role === 'opening' || role === 'closing';

    // Kick on one and three, soft snare on two and four. Don't restart at cuts.
    if (slot % 2 === 0) {
      play('kick', beat, 0, 0.52, slot === 0 ? 0.31 : 0.27);
      play('bass', beat, chord.root, slot === 0 ? 1.22 : 1.04, slot === 0 ? 0.24 : 0.216);
    } else {
      play('brush', beat, 0, 0.36, full ? 0.194 : 0.16, -0.04);
    }
    play('shaker', beat + 0.5, 0, 0.22, sparse ? 0.062 : 0.092, 0.15);
    if (full) play('shaker', beat, 0, 0.1, 0.038, 0.15);

    // A short fifth answers the root. The last eighth leads back to D.
    if (slot === 1) play('bass', beat + 0.5, chord.root + 7, 0.34, 0.139);
    if (slot === 3 && bar % 2 && beat + 1 < finish) play('bass', beat + 0.5, pickup, 0.32, 0.126);
    if (slot === 0) keys(beat, chord, 1.62, 0.071);
    if (slot === 2 && !sparse) keys(beat + 0.5, chord, 0.52, 0.046);
  }

  // Accent just the send and the confirmation with a muted percussion tap.
  // Snap to the nearest sixteenth, leaving the groove itself untouched.
  let previous = -Infinity;
  for (const cue of cues.messages) {
    if (cue.kind !== 'send' && cue.kind !== 'confirmation') continue;
    const beat = Math.round(cue.frame / fps / pulse * 4) / 4;
    if (beat - previous < 3 || beat >= finish - 1) continue;
    play('pop', beat, 7, 0.15, 0.043, 0.08);
    previous = beat;
  }

  // Resolve with the same instruments and voicing as the opening.
  const ring = (duration / pulse - finish) * 0.64;
  play('kick', finish, 0, 0.46, 0.21);
  play('bass', finish, home.root, ring, 0.2);
  keys(finish, home, ring, 0.081);
  return { preset: 'soft-motion-v2', seed, bpm, tonic, duration, notes: notes.sort((a, b) => a.time - b.time) };
}
