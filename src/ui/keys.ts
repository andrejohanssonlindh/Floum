export interface Key {
  midi: number;
  x: number;
  width: number;
  black: boolean;
}

const LOWEST = 21;
const HIGHEST = 108;
const WIDEST_WHITE_KEY = 44;
const BLACK = new Set([1, 3, 6, 8, 10]);
/** Black keys don't sit exactly on the crack between two white keys; this is the shift, in key widths. */
const LEAN: Record<number, number> = { 1: -0.08, 3: 0.08, 6: -0.1, 8: 0, 10: 0.1 };

export const isBlack = (midi: number) => BLACK.has(midi % 12);

function whiteCount(low: number, high: number) {
  let count = 0;
  for (let m = low; m <= high; m++) if (!isBlack(m)) count++;
  return count;
}

/** Whole octaves around the song, with more added on wide screens so the keys don't get huge. */
export function keyRange(notes: { midi: number }[], width: number, full: boolean): [number, number] {
  if (full || !notes.length) return [LOWEST, HIGHEST];
  let lowest = HIGHEST;
  let highest = LOWEST;
  for (const { midi } of notes) {
    lowest = Math.min(lowest, midi);
    highest = Math.max(highest, midi);
  }
  let low = Math.floor(lowest / 12) * 12;
  let high = Math.floor(highest / 12) * 12 + 11;
  for (let below = true; width / whiteCount(Math.max(low, LOWEST), Math.min(high, HIGHEST)) > WIDEST_WHITE_KEY; below = !below) {
    if (low <= LOWEST && high >= HIGHEST) break;
    if (below) low -= 12;
    else high += 12;
  }
  return [Math.max(low, LOWEST), Math.min(high, HIGHEST)];
}

/** Lays keys out left to right. `low` and `high` must be white keys. */
export function layoutKeys(low: number, high: number, width: number): Map<number, Key> {
  const white = width / whiteCount(low, high);
  const keys = new Map<number, Key>();
  let x = 0;
  for (let midi = low; midi <= high; midi++) {
    if (isBlack(midi)) {
      const w = white * 0.6;
      keys.set(midi, { midi, x: x - w / 2 + LEAN[midi % 12] * white, width: w, black: true });
    } else {
      keys.set(midi, { midi, x, width: white, black: false });
      x += white;
    }
  }
  return keys;
}
