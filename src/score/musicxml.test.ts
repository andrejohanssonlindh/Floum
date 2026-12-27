import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { examples } from '../examples';
import { scoreText } from './file';
import { parseMusicXml, ScoreError } from './musicxml';

const pitch = (name: string) => `<pitch><step>${name[0]}</step><octave>${name.at(-1)}</octave></pitch>`;
const n = (name: string, duration: number, extra = '', before = '') =>
  `<note>${before}${name === 'r' ? '<rest/>' : pitch(name)}<duration>${duration}</duration>${extra}</note>`;
const ATTRIBUTES = '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const measure = (content: string, number: number) => `<measure number="${number}">${content}</measure>`;
const score = (...measures: string[]) =>
  `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${measures
    .map((m, i) => measure((i ? '' : ATTRIBUTES) + m, i + 1)).join('')}</part></score-partwise>`;
const brief = (xml: string) => parseMusicXml(xml).notes.map((x) => [x.midi, x.start, x.duration]);

describe('parseMusicXml', () => {
  it('reads pitch, chords, rests and lengths', () => {
    expect(brief(score(n('C4', 2) + n('E4', 2, '', '<chord/>') + n('r', 2) + n('G4', 4)))).toEqual([
      [60, 0, 1], [64, 0, 1], [67, 2, 2],
    ]);
  });

  it('places a second voice with backup', () => {
    expect(brief(score(n('C5', 8) + '<backup><duration>8</duration></backup>' + n('C3', 4) + n('D3', 4)))).toEqual([
      [48, 0, 2], [72, 0, 4], [50, 2, 2],
    ]);
  });

  it('joins ties across bar lines, also when two voices hold the same note', () => {
    const held = (type: string) => n('A4', 8, `<tie type="${type}"/>`);
    const both = (type: string) => held(type) + '<backup><duration>8</duration></backup>' + held(type);
    expect(brief(score(both('start'), both('stop')))).toEqual([[69, 0, 8]]);
  });

  it('plays grace notes just before the beat', () => {
    expect(brief(score(n('C4', 4) + `<note><grace/>${pitch('D4')}</note>` + n('E4', 4)))).toEqual([
      [60, 0, 2], [62, 1.875, 0.125], [64, 2, 2],
    ]);
  });

  it('leaves cue notes silent but keeps their time', () => {
    expect(brief(score(n('C4', 4, '', '<cue/>') + n('E4', 4)))).toEqual([[64, 2, 2]]);
  });

  it('lifts a key before it is pressed again', () => {
    const xml = score(n('C4', 8) + '<backup><duration>4</duration></backup>' + n('C4', 4));
    expect(brief(xml)).toEqual([[60, 0, 2], [60, 2, 2]]);
  });

  it('follows tempo changes, and marks a missing tempo as a guess', () => {
    const song = parseMusicXml(score(`<sound tempo="60"/>${n('C4', 4)}<sound tempo="120"/>${n('D4', 4)}`));
    expect(song.notes.map((x) => [x.startSec, x.endSec])).toEqual([[0, 2], [2, 3]]);
    expect(song.tempoIsGuess).toBe(false);
    expect(parseMusicXml(score(n('C4', 8))).tempoIsGuess).toBe(true);
  });

  it('points out measures that do not add up', () => {
    const { issues } = parseMusicXml(score(n('C4', 8), n('C4', 6), n('C4', 10), n('C4', 8)));
    expect(issues.map((i) => i.measure)).toEqual(['2', '3']);
  });

  it('points out a hand that stops early', () => {
    const staff = (number: number) => `<voice>${number}</voice><staff>${number}</staff>`;
    const xml = score('<attributes><staves>2</staves></attributes>' + n('C5', 8, staff(1)) +
      '<backup><duration>8</duration></backup>' + n('C3', 4, staff(2)));
    const song = parseMusicXml(xml);
    expect(song.notes.map((x) => x.hand)).toEqual(['left', 'right']);
    expect(song.issues).toHaveLength(1);
    expect(song.issues[0].message).toContain('left hand');
  });

  it('refuses files that are not scores', () => {
    expect(() => parseMusicXml('hello')).toThrow(ScoreError);
    expect(() => parseMusicXml('<html/>')).toThrow(ScoreError);
    expect(() => parseMusicXml(score(n('r', 8)))).toThrow(ScoreError);
  });
});

describe('scoreText', () => {
  it('opens zipped scores by their container file', () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="b.xml"/></rootfiles></container>'),
      'a.xml': strToU8('<wrong/>'),
      'b.xml': strToU8('<right/>'),
    });
    expect(scoreText(zip)).toBe('<right/>');
  });

  it('reads UTF-16', () => {
    const body = [...'<ü/>'].flatMap((c) => [c.charCodeAt(0), 0]);
    expect(scoreText(new Uint8Array([0xff, 0xfe, ...body]))).toBe('<ü/>');
  });
});

describe('examples', () => {
  it.each(examples)('$title has no measures to check', ({ xml }) => {
    expect(parseMusicXml(xml).issues).toEqual([]);
  });

  it('plays the Für Elise repeat with its two endings', () => {
    const song = parseMusicXml(examples.find((e) => e.title === 'Für Elise')!.xml);
    expect(song.bars.map((b) => b.number).join(' ')).toBe('0 1 2 3 4 5 6 7 8 0 1 2 3 4 5 6 7 9');
  });
});
