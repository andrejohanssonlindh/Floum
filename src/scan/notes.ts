import { midiOf, pitchOfKey, type Sound, type Tie } from './measures';

/** One note on its own, which is easier to edit than a chord. */
export interface SingleNote {
  start: number;
  length: number;
  pitch: string;
  tie: Tie;
}

export const LOWEST = 21;
export const HIGHEST = 108;

export const splitChords = (sounds: Sound[]): SingleNote[] =>
  sounds.flatMap(({ start, length, tie, pitches }) => pitches.map((pitch) => ({ start, length, tie, pitch })));

/**
 * Joins notes that are struck and released together into chords, and fills silences with rests up to
 * the measure's end, so that the measure still adds up.
 */
export function joinChords(notes: SingleNote[], end: number): Sound[] {
  const sounds: Sound[] = [];
  for (const { start, length, tie, pitch } of notes) {
    const chord = sounds.find((s) => s.start === start && s.length === length && s.tie === tie);
    if (!chord) sounds.push({ start, length, tie, pitches: [pitch] });
    else if (!chord.pitches.includes(pitch)) chord.pitches.push(pitch);
  }
  sounds.sort((a, b) => a.start - b.start || b.length - a.length);
  const rests: Sound[] = [];
  let reached = 0;
  for (const { start, length } of [...sounds, { start: end, length: 0 }]) {
    if (start > reached) rests.push({ start: reached, length: start - reached, tie: 'none', pitches: [] });
    reached = Math.max(reached, start + length);
  }
  return [...sounds, ...rests].sort((a, b) => a.start - b.start || b.length - a.length);
}

export interface Limits {
  /** Where the measure ends. */
  end: number;
  /** The smallest step in time. */
  step: number;
  /** Sharps when positive, flats when negative. */
  key: number;
}

/** Moves a note by keys on the piano. It stays put rather than leave the keyboard. */
export function movePitch(note: SingleNote, by: number, key: number): SingleNote {
  const midi = midiOf(note.pitch)! + by;
  if (midi < LOWEST || midi > HIGHEST) return note;
  // A whole octave keeps the note's name, such as B sharp.
  const pitch = by % 12 ? pitchOfKey(midi, key) : note.pitch.replace(/-?\d+$/, (octave) => String(Number(octave) + by / 12));
  return { ...note, pitch };
}

export function moveStart(note: SingleNote, direction: 1 | -1, { end, step }: Limits): SingleNote {
  // From between two steps, this goes to the nearest one on that side.
  const start = direction > 0 ? (Math.floor(note.start / step) + 1) * step : (Math.ceil(note.start / step) - 1) * step;
  if (start < 0 || start >= end) return note;
  return { ...note, start, length: Math.min(note.length, end - start) };
}

export function changeLength(note: SingleNote, direction: 1 | -1, { end, step }: Limits): SingleNote {
  const length = Math.min(end - note.start, note.length + direction * step);
  return length > 0 ? { ...note, length } : note;
}
