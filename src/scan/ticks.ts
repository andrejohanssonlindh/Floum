/** Positions inside a measure are whole numbers, so that thirds and fifths of a beat stay exact. */
export const TICKS = 10080; // Per quarter note. Divides by 2, 3, 5, 7 and 9, down to 128th notes.

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Writes ticks as quarter notes: 5040 becomes "1/2". */
export function toFraction(ticks: number): string {
  const d = gcd(ticks, TICKS);
  return d === TICKS ? String(ticks / TICKS) : `${ticks / d}/${TICKS / d}`;
}

/** Reads "3", "1/2" or "0.75". Returns undefined for anything else, or a value too fine to place. */
export function fromFraction(value: string): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*$/.exec(value);
  if (!match) return undefined;
  const ticks = (Number(match[1]) * TICKS) / Number(match[2] ?? 1);
  return Number.isFinite(ticks) && Math.abs(ticks - Math.round(ticks)) < 1e-6 ? Math.round(ticks) : undefined;
}
