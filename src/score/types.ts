export type Hand = 'right' | 'left';

export interface Note {
  midi: number;
  /** Spelling from the score, so F sharp is not shown as G flat. */
  step: string;
  alter: number;
  hand: Hand;
  /** Position and length in quarter notes, with repeats written out. */
  start: number;
  duration: number;
  /** The same in seconds at the score's own tempo. */
  startSec: number;
  endSec: number;
  /** Index into Song.sourceMeasures: where in the printed score this came from. */
  source: number;
}

export interface Bar {
  /** Measure number as printed. */
  number: string;
  start: number;
  startSec: number;
  /** Index into Song.sourceMeasures. */
  source: number;
}

/**
 * A place where the score doesn't add up. Scanned music will have some of these,
 * and they are the measures worth checking against the original page.
 */
export interface Issue {
  measure: string;
  message: string;
}

export interface PartInfo {
  id: string;
  name: string;
}

export interface Song {
  title: string;
  composer: string;
  parts: PartInfo[];
  /** Ids of the parts whose notes are included. */
  selectedParts: string[];
  notes: Note[];
  bars: Bar[];
  sourceMeasures: string[];
  issues: Issue[];
  durationSec: number;
  /** Opening tempo in quarter notes per minute; tempoIsGuess when the score gives none. */
  tempo: number;
  tempoIsGuess: boolean;
}
