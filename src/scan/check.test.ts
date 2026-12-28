import { describe, expect, it } from 'vitest';
import { describeLine, readAnswer, type Answer } from './check';
import { areaOf, findLines, type Place, type Scan } from './lines';
import type { MeasureReading, Sound } from './measures';
import { TICKS } from './ticks';

const quarter = (start: number, pitch: string): Sound => ({ start: start * TICKS, length: TICKS, pitches: [pitch], tie: 'none' });
const reading = (number: string): MeasureReading => ({
  number, nominal: 2 * TICKS, time: '2/4', key: -1,
  hands: { right: [quarter(0, 'C5'), quarter(1, 'D5')], left: [quarter(0, 'Bb2')] },
});
const places: Place[] = [
  { page: 0, box: [100, 200, 300, 400] }, { page: 0, box: [400, 210, 600, 390] },
  { page: 0, box: [100, 700, 500, 900] }, { page: 0, box: null },
  { page: 1, box: [600, 200, 800, 400] },
];
const page = { url: '', width: 1000, height: 1400 };
const scan: Scan = { title: '', xml: '', pages: [page, page], places, readings: ['1', '2', '3', '4', '5'].map(reading), unreadPages: [] };
const lines = findLines(places, scan.pages);
const answer = (part: Partial<Answer>): Answer => ({ corrections: [], barsNotOnPage: [], unsure: [], tempos: [], ...part });
const note = (start: string, length: string, ...pitches: string[]) => ({ start, length, pitches, tie: 'none' as const });
const correction = (bar: number, ...notes: ReturnType<typeof note>[]) => ({ bar, hand: 'right' as const, notes, reason: 'Why.' });

describe('findLines', () => {
  it('starts a line where the music goes back to the left, or to a new page', () => {
    expect(lines.map((l) => l.measures)).toEqual([[0, 1], [2, 3], [4]]);
  });

  it('cuts out each line without the notes of the next', () => {
    const [first, second] = lines.map((l) => l.area);
    expect(first.y).toBeLessThan(200);
    expect(first.y + first.height).toBeGreaterThan(400);
    expect(first.y + first.height).toBeLessThanOrEqual(700);
    expect(second.y).toBeGreaterThanOrEqual(400);
  });

  it('shows one measure with what is next to it, and the whole line when its place is unknown', () => {
    const area = areaOf(lines[0], places, 1);
    expect([area.x, area.width]).toEqual([300, 325]);
    expect(areaOf(lines[1], places, 3)).toEqual(lines[1].area);
  });
});

describe('describeLine', () => {
  it('writes out the reading and the measure before it', () => {
    const text = describeLine(lines[1], scan);
    expect(text).toContain('Bar 3 (2/4, 1 flat)\n  right: 0 C5 for 1, 1 D5 for 1\n  left: 0 Bb2 for 1');
    expect(text).toMatch(/follow ties:\nBar 2/);
  });
});

describe('readAnswer', () => {
  const read = (part: Partial<Answer>) => readAnswer(answer(part), lines[0], scan);

  it('turns a correction into a change that knows what it replaces', () => {
    const { changes } = read({ corrections: [correction(2, note('0', '1/2', 'C5'), note('1/2', '3/2', 'F#5'))] });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ measure: 1, status: 'new', replace: { hand: 'right', before: scan.readings[1].hands.right } });
    expect(changes[0].replace!.after[1]).toEqual({ start: TICKS / 2, length: 1.5 * TICKS, pitches: ['F#5'], tie: 'none' });
  });

  it('ignores a correction that changes nothing, or a measure outside the line', () => {
    const same = correction(1, note('0', '1', 'C5'), note('1', '1', 'D5'));
    expect(read({ corrections: [same, correction(3, note('0', '2', 'C5')), correction(99)] }).changes).toEqual([]);
  });

  it('asks the learner about a correction that makes no sense', () => {
    for (const bad of [note('0', '3', 'C5'), note('0', '1', 'H5'), note('x', '1', 'C5'), note('0', '0', 'C5')]) {
      const { changes, unsure } = read({ corrections: [correction(1, bad)] });
      expect(changes).toEqual([]);
      expect(unsure).toHaveLength(1);
    }
  });

  it('removes a measure that is not on the page', () => {
    const { changes } = read({ barsNotOnPage: [2], corrections: [correction(2, note('0', '2', 'C5'))] });
    expect(changes).toEqual([{ id: '2', measure: 1, reason: 'This measure is not on the page.', by: 'claude', status: 'new' }]);
  });

  it('keeps only tempos that can be played', () => {
    const tempo = (quarterNotesPerMinute: number) => ({ bar: 1, marking: 'Lento', quarterNotesPerMinute, numberIsPrinted: false });
    expect(read({ tempos: [tempo(0), tempo(52.4)] }).tempos.map((t) => t.quarterNotesPerMinute)).toEqual([52]);
  });
});
