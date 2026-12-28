import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../score/musicxml';
import { correctedScore, fingerprint, readMeasures, type Change, type Sound } from './measures';
import { fromFraction, TICKS, toFraction } from './ticks';

const note = (name: string, duration: number, staff: number, extra = '') => {
  const pitch = name === 'r' ? '<rest/>' : `<pitch><step>${name[0]}</step>${name.includes('#') ? '<alter>1</alter>' : ''}<octave>${name.at(-1)}</octave></pitch>`;
  return `<note>${extra}${pitch}<duration>${duration}</duration><voice>${staff === 1 ? 1 : 5}</voice><staff>${staff}</staff></note>`;
};
const back = (duration: number) => `<backup><duration>${duration}</duration></backup>`;
const ATTRIBUTES = `<attributes><divisions>2</divisions><key><fifths>1</fifths></key>
  <time><beats>3</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>`;
const score = (...measures: string[]) =>
  `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${measures
    .map((m, i) => `<measure number="${i + 1}">${i ? '' : ATTRIBUTES}${m}</measure>`).join('')}</part></score-partwise>`;

const XML = score(
  note('F#5', 2, 1) + note('A5', 2, 1, '<chord/>') + note('G5', 4, 1) + back(6) + note('C3', 6, 2),
  note('D5', 6, 1) + back(6) + note('G3', 6, 2) + '<barline location="right"><repeat direction="backward"/></barline>',
  note('E5', 6, 1) + back(6) + note('E3', 6, 2),
);
const sound = (start: string, length: string, ...pitches: string[]): Sound =>
  ({ start: fromFraction(start)!, length: fromFraction(length)!, pitches, tie: 'none' });
const change = (measure: number, replace?: Change['replace'], status: Change['status'] = 'new'): Change =>
  ({ id: String(measure), measure, replace, reason: '', by: 'claude', status });
const heard = (xml: string) => parseMusicXml(xml).notes.map((n) => [n.midi, +n.start.toFixed(3), +n.duration.toFixed(3), n.hand]);

describe('ticks', () => {
  it('reads and writes parts of a beat exactly', () => {
    for (const value of ['0', '3', '1/2', '4/3', '7/16', '2/5']) expect(toFraction(fromFraction(value)!)).toBe(value);
    expect(fromFraction('0.75')).toBe(0.75 * TICKS);
    for (const value of ['', 'x', '1/0', '-1', '1/11']) expect(fromFraction(value)).toBeUndefined();
  });
});

describe('readMeasures', () => {
  it('lists what each hand plays', () => {
    const [first] = readMeasures(XML);
    expect(first).toMatchObject({ number: '1', time: '3/4', key: 1, nominal: 3 * TICKS });
    expect(first.hands.right).toEqual([sound('0', '1', 'F#5', 'A5'), sound('1', '2', 'G5')]);
    expect(first.hands.left).toEqual([sound('0', '3', 'C3')]);
  });
});

describe('a piano read as two parts', () => {
  const part = (id: string, clef: string, name: string) =>
    `<part id="${id}"><measure number="1"><attributes><divisions>1</divisions><clef><sign>${clef}</sign></clef></attributes>
     <note><pitch><step>${name[0]}</step><octave>${name[1]}</octave></pitch><duration>4</duration></note></measure></part>`;
  const xml = `<score-partwise><part-list><score-part id="P1"/><score-part id="P2"/></part-list>${part('P1', 'G', 'C5')}${part('P2', 'F', 'C3')}</score-partwise>`;

  it('is read and corrected as two hands', () => {
    expect(readMeasures(xml)[0].hands).toEqual({ right: [sound('0', '4', 'C5')], left: [sound('0', '4', 'C3')] });
    const fixed = correctedScore(xml, [change(0, { hand: 'left', before: [], after: [sound('0', '4', 'D3')] })], []);
    expect(heard(fixed)).toEqual([[50, 0, 4, 'left'], [72, 0, 4, 'right']]);
  });
});

describe('correctedScore', () => {
  it('changes nothing when nothing was corrected', () => {
    expect(heard(correctedScore(XML, [], []))).toEqual(heard(XML));
  });

  it('writes one hand anew, with triplets, and keeps the other hand and the repeat', () => {
    const after = [sound('0', '1/3', 'D5'), sound('1/3', '1/3', 'E5'), sound('2/3', '1/3', 'Bb4'), sound('1', '2', 'C5', 'E5')];
    const xml = correctedScore(XML, [change(1, { hand: 'right', before: [], after })], []);
    expect(readMeasures(xml)[1].hands).toEqual({ right: after, left: [sound('0', '3', 'G3')] });
    const song = parseMusicXml(xml);
    expect(song.bars.map((b) => b.number)).toEqual(['1', '2', '1', '2', '3']);
    expect(song.issues).toEqual([]);
  });

  it('writes voices that overlap', () => {
    const after = [sound('0', '3', 'C6'), sound('0', '1', 'E5'), sound('1', '2', 'F5')];
    const xml = correctedScore(XML, [change(0, { hand: 'right', before: [], after })], []);
    expect(fingerprint(readMeasures(xml)[0].hands.right!)).toBe(fingerprint(after));
  });

  it('shortens a measure that was read too long', () => {
    const long = score(note('D5', 8, 1) + back(8) + note('G3', 6, 2), note('E5', 6, 1));
    const xml = correctedScore(long, [change(0, { hand: 'right', before: [], after: [sound('0', '3', 'D5')] })], []);
    expect(parseMusicXml(xml).bars[1].start).toBe(3);
  });

  it('keeps the rest of a chord that reaches into the other hand', () => {
    const crossed = score(note('G4', 6, 1) + note('C3', 6, 2, '<chord/>'));
    const xml = correctedScore(crossed, [change(0, { hand: 'right', before: [], after: [sound('0', '3', 'A4')] })], []);
    expect(heard(xml)).toEqual([[48, 0, 3, 'left'], [69, 0, 3, 'right']]);
  });

  it('removes a measure that is not on the page, but not its signatures', () => {
    const xml = correctedScore(XML, [change(0)], []);
    expect(readMeasures(xml).map((m) => [m.number, m.time, m.key])).toEqual([['2', '3/4', 1], ['3', '3/4', 1]]);
    expect(heard(xml)).toHaveLength(6);
  });

  it('leaves out what was undone', () => {
    expect(heard(correctedScore(XML, [change(0, undefined, 'undone')], []))).toEqual(heard(XML));
  });

  it('sets the tempo', () => {
    const song = parseMusicXml(correctedScore(XML, [], [{ measure: 0, quarterNotesPerMinute: 72 }]));
    expect([song.tempo, song.tempoIsGuess]).toEqual([72, false]);
  });

  it('sets the tempo of a score that already has one', () => {
    const marks = `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>50</per-minute></metronome></direction-type>
      <sound tempo="50"/></direction><sound tempo="60"/>`;
    const marked = score(marks + note('D5', 6, 1), note('E5', 6, 1));
    const song = parseMusicXml(correctedScore(marked, [], [{ measure: 0, quarterNotesPerMinute: 72 }]));
    expect([song.tempo, song.durationSec]).toEqual([72, 5]);
  });
});
