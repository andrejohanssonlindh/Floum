import { expect, it } from 'vitest';
import { Ear, FRAME, pitchOf } from './ear';

const RATE = 44100;
const HOP = Math.round(RATE * 0.025);

/** A simple struck string: harmonics that fade, over a little noise. */
function sound(seconds: number, notes: { midi: number; at: number }[]): Float32Array {
  let seed = 1;
  const out = Float32Array.from({ length: seconds * RATE }, () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * 0.001;
  });
  for (const { midi, at } of notes) {
    for (let n = 1; n <= 8; n++) {
      for (let i = Math.round(at * RATE); i < out.length; i++) {
        const t = i / RATE - at;
        out[i] += (0.2 / n) * Math.exp(-t * (1.5 + n)) * Math.sin(2 * Math.PI * pitchOf(midi) * n * t);
      }
    }
  }
  return out;
}

/** Every strike reported while listening for the wanted keys. */
function listen(samples: Float32Array, wanted: number[]) {
  const ear = new Ear(RATE);
  const strikes: { midi: number; at: number }[] = [];
  for (let end = FRAME; end <= samples.length; end += HOP) {
    for (const midi of ear.hear(samples.subarray(end - FRAME, end), wanted)) strikes.push({ midi, at: end / RATE });
  }
  return strikes;
}

it.each([43, 52, 60, 72, 84])('hears key %i once, soon after it is struck', (midi) => {
  const strikes = listen(sound(1.5, [{ midi, at: 0.6 }]), [midi]);
  expect(strikes).toHaveLength(1);
  expect(strikes[0].at).toBeGreaterThan(0.6);
  expect(strikes[0].at).toBeLessThan(0.85);
});

it.each([-24, -12, -7, -2, -1, 1, 2, 5, 7, 12])('is not fooled by a key %i semitones away', (offset) => {
  expect(listen(sound(1.5, [{ midi: 64 + offset, at: 0.6 }]), [64])).toEqual([]);
});

it('hears every note of a chord', () => {
  const chord = [48, 60, 64, 67];
  const strikes = listen(sound(1.2, chord.map((midi) => ({ midi, at: 0.6 }))), chord);
  expect(strikes.map((s) => s.midi).sort()).toEqual(chord);
});

it('counts the same key again when it is struck again', () => {
  expect(listen(sound(2, [{ midi: 64, at: 0.5 }, { midi: 64, at: 1.2 }]), [64])).toHaveLength(2);
});

it('hears nothing in a quiet room', () => {
  expect(listen(sound(1.5, []), [48, 60, 64])).toEqual([]);
});
