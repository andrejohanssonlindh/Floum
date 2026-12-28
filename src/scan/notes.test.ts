import { describe, expect, it } from 'vitest';
import { changeLength, joinChords, movePitch, moveStart, splitChords, type SingleNote } from './notes';
import { TICKS } from './ticks';

const note = (start: number, length: number, pitch = 'C4'): SingleNote =>
  ({ start: start * TICKS, length: length * TICKS, pitch, tie: 'none' });
const limits = { end: 3 * TICKS, step: TICKS / 2, key: 1 };

describe('editing notes', () => {
  it('joins chords again and fills the silence with rests', () => {
    const sounds = joinChords([note(1, 1, 'C4'), note(1, 1, 'E4')], 3 * TICKS);
    expect(sounds.map((s) => [s.start / TICKS, s.length / TICKS, s.pitches])).toEqual([[0, 1, []], [1, 1, ['C4', 'E4']], [2, 1, []]]);
    expect(splitChords(sounds)).toHaveLength(2);
    expect(joinChords([], 3 * TICKS)).toEqual([{ start: 0, length: 3 * TICKS, tie: 'none', pitches: [] }]);
  });

  it('names a moved note by the key signature, and keeps the name in another octave', () => {
    expect(movePitch(note(0, 1, 'C4'), 1, 1).pitch).toBe('C#4');
    expect(movePitch(note(0, 1, 'C4'), 1, -1).pitch).toBe('Db4');
    expect(movePitch(note(0, 1, 'C4'), -1, 0).pitch).toBe('B3');
    expect(movePitch(note(0, 1, 'B#3'), 12, 1).pitch).toBe('B#4');
    expect(movePitch(note(0, 1, 'C8'), 1, 0).pitch).toBe('C8');
  });

  it('keeps a note inside its measure', () => {
    expect(moveStart(note(0, 1), -1, limits).start).toBe(0);
    expect(moveStart(note(2, 1), 1, limits)).toMatchObject({ start: 2.5 * TICKS, length: 0.5 * TICKS });
    expect(moveStart(note(1 / 3, 1), 1, limits).start).toBe(0.5 * TICKS);
    expect(changeLength(note(2, 1), 1, limits).length).toBe(TICKS);
    expect(changeLength(note(0, 0.5), -1, limits).length).toBe(0.5 * TICKS);
  });
});
