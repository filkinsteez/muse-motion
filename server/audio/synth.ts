import type { Note, Score, Voice } from './compose';

export const RATE = 48000;
const tau = Math.PI * 2;
const { sin, exp, tanh } = Math;

function noiseGenerator(seed: number) {
  let state = (seed * 0x100000000) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state / 0x80000000;
  };
}

type Bus = 'music' | 'rhythm' | 'low' | 'effects';
const routing: Record<Voice, Bus> = {
  keys: 'music', bass: 'low',
  kick: 'rhythm', shaker: 'rhythm', brush: 'rhythm', pop: 'effects',
};

function renderNote(samples: Float32Array, note: Note) {
  const { voice, time, duration, level, pan, seed } = note;
  const left = level * Math.sqrt(1 - pan);
  const right = level * Math.sqrt(1 + pan);
  const omega = tau * 440 * 2 ** ((note.midi - 69) / 12);
  const start = Math.round(time * RATE);
  const release = voice === 'keys' ? 0.19 : 0.035;
  const end = Math.min(samples.length / 2, start + Math.ceil((duration + release) * RATE));
  const noise = noiseGenerator(seed);
  let slow = 0;
  let fast = 0;
  let filtered = 0;
  for (let frame = start; frame < end; frame++) {
    const t = (frame - start) / RATE;
    const phase = omega * t;
    const damping = Math.max(0, t - duration) / release;
    let value: number;
    switch (voice) {
      case 'keys': {
        const tine = sin(phase + 0.38 * exp(-8 * t) * sin(phase * 2.003));
        const body = 0.28 * sin(phase * 2) + 0.12 * sin(phase * 3) * exp(-5 * t);
        value = (tine + body) * (1 - exp(-150 * t)) * exp(-1.65 * t);
        break;
      }
      case 'bass': {
        // Short kick transient first, then a rounded, centered bass note. Keep
        // enough of the string's upper harmonics to follow it on small speakers.
        const string = sin(phase) + 0.52 * sin(phase * 2) + 0.29 * sin(phase * 3);
        const attack = (0.22 * sin(phase * 4) + 0.14 * sin(phase * 5)) * exp(-9 * t);
        filtered += (0.055 + 0.15 * exp(-14 * t)) * (string + attack - filtered);
        value = tanh(filtered) * (1 - exp(-100 * t)) * exp(-1.55 * t);
        break;
      }
      case 'kick': {
        const drum = sin(tau * (51 * t + 1.12 * (1 - exp(-86 * t))));
        const beater = (0.23 * sin(tau * 228 * t) + 0.15 * noise()) * exp(-105 * t);
        value = (drum + beater) * (1 - exp(-1300 * t)) * exp(-17 * t);
        break;
      }
      case 'brush':
      case 'shaker': {
        const white = noise();
        slow += 0.18 * (white - slow);
        fast += 0.72 * (white - fast);
        if (voice === 'shaker') {
          // Center the tick in the audible mid-highs even on a phone speaker.
          value = (fast - slow) * (1 - exp(-350 * t)) * exp(-27 * t);
        } else {
          const skin = 0.39 * sin(tau * 196 * t) * exp(-30 * t);
          const wires = (fast - slow) * (1 + 0.27 * sin(t * 590));
          value = (wires + skin) * (1 - exp(-850 * t)) * exp(-16 * t);
        }
        break;
      }
      case 'pop': {
        value = (sin(phase * 2) + 0.38 * sin(phase * 4.1) + 0.3 * noise()) * (1 - exp(-900 * t)) * exp(-52 * t);
        break;
      }
    }
    value *= (1 - damping) ** 2;
    samples[frame * 2] += left * value;
    samples[frame * 2 + 1] += right * value;
  }
}

// Four cross-coupled delay lines with damped reflections. The short, unequal
// lengths spread the early reflections across stereo without widening the bass.
function room() {
  const lines = [1493, 1789, 2137, 2549].map(size => new Float32Array(size));
  const state = new Float64Array(4);
  return (frame: number, input: number) => {
    let sum = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      state[i] += 0.39 * (line[frame % line.length] - state[i]);
      sum += state[i];
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      line[frame % line.length] = input + 0.63 * (state[i] - sum * 0.5);
    }
    return state;
  };
}

/** Interleaved stereo float PCM. All note starts are rounded once at the sample boundary. */
export function synthesize(score: Score): Float32Array {
  const frames = Math.round(score.duration * RATE);
  const stereo = () => new Float32Array(frames * 2);
  const buses = { music: stereo(), low: stereo(), rhythm: stereo(), effects: stereo() };
  for (const note of score.notes) renderNote(buses[routing[note.voice]], note);
  const { music, low, rhythm, effects } = buses;
  const reflect = room();
  const body = [0, 0];
  let duck = 0;
  for (let frame = 0; frame < frames; frame++) {
    const pos = frame * 2;
    const send = (music[pos] + music[pos + 1]) * 0.5 + effects[pos] * 0.15;
    const wet = reflect(frame, send);
    const fade = Math.min(1, frame / 360, (frames - frame - 1) / Math.min(frames / 4, RATE * 0.24));
    duck = Math.max(duck * 0.99974, Math.min(0.23, Math.abs(effects[pos]) * 4));
    for (let side = 0; side < 2; side++) {
      const i = pos + side;
      // Make room for the gesture in the bright part of the accompaniment.
      body[side] += 0.072 * (music[i] - body[side]);
      const bed = music[i] + (0.24 - duck) * (music[i] - body[side]);
      const reflections = 0.054 * wet[side] + 0.04 * wet[side + 2];
      const mix = bed + low[i] + rhythm[i] + effects[i] + reflections;
      music[i] = fade * tanh(1.48 * mix);
      if (!Number.isFinite(music[i])) throw new Error('Invalid audio sample at frame ' + frame);
    }
  }
  return music;
}
