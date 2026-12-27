// Writes the example songs in src/examples. The music is in the public domain and was
// typed in here from scratch, so no publisher's edition is copied.
// Notation: "D5:q" is a quarter-note D5, "C3+G3:h" a chord, "r:e" a rest, "|" a bar line.
import { writeFileSync } from 'node:fs';

const LENGTHS = { s: 1, e: 2, 'e.': 3, q: 4, 'q.': 6, h: 8, 'h.': 12, w: 16 }; // sixteenths
const TYPES = { s: '16th', e: 'eighth', q: 'quarter', h: 'half', w: 'whole' };

const songs = [
  {
    file: 'ode-to-joy', title: 'Ode to Joy', composer: 'Ludwig van Beethoven', time: [4, 4], fifths: 0, tempo: 108,
    right: `E4:q E4:q F4:q G4:q | G4:q F4:q E4:q D4:q | C4:q C4:q D4:q E4:q | E4:q. D4:e D4:h |
            E4:q E4:q F4:q G4:q | G4:q F4:q E4:q D4:q | C4:q C4:q D4:q E4:q | D4:q. C4:e C4:h |
            D4:q D4:q E4:q C4:q | D4:q E4:e F4:e E4:q C4:q | D4:q E4:e F4:e E4:q D4:q | C4:q D4:q G3:h |
            E4:q E4:q F4:q G4:q | G4:q F4:q E4:q D4:q | C4:q C4:q D4:q E4:q | D4:q. C4:e C4:h`,
    left: `C3+G3:w | B2+G3:w | C3+G3:w | G2+G3:w | C3+G3:w | B2+G3:w | C3+G3:h A2:h | G2:h C3:h |
           G2:w | G2:h C3:h | G2:h G2+B2:h | A2:h G2:h | C3+G3:w | B2+G3:w | C3+G3:h A2:h | G2:h C3:h`,
  },
  {
    file: 'minuet-in-g', title: 'Minuet in G (first part)', composer: 'Christian Petzold', time: [3, 4], fifths: 1, tempo: 112,
    repeatEnd: 16,
    right: `D5:q G4:e A4:e B4:e C5:e | D5:q G4:q G4:q | E5:q C5:e D5:e E5:e F#5:e | G5:q G4:q G4:q |
            C5:q D5:e C5:e B4:e A4:e | B4:q C5:e B4:e A4:e G4:e | F#4:q G4:e A4:e B4:e G4:e | A4:h. |
            D5:q G4:e A4:e B4:e C5:e | D5:q G4:q G4:q | E5:q C5:e D5:e E5:e F#5:e | G5:q G4:q G4:q |
            C5:q D5:e C5:e B4:e A4:e | B4:q C5:e B4:e A4:e G4:e | A4:q B4:e A4:e G4:e F#4:e | G4:h.`,
    left: `G3+B3+D4:h A3:q | B3:h. | C4:h. | B3:h. | A3:h. | G3:h. | D4:q B3:q G3:q | D4:q D3:e C4:e B3:e A3:e |
           B3:h A3:q | G3:q B3:q G3:q | C4:h. | B3:q C4:e B3:e A3:e G3:e | A3:h F#3:q | G3:h B3:q | C4:q D4:q D3:q | G3:h G2:q`,
  },
  {
    file: 'fur-elise', title: 'Für Elise (opening)', composer: 'Ludwig van Beethoven', time: [3, 8], fifths: 0, tempo: 72,
    pickup: true, repeatStart: 1, repeatEnd: 9, endings: { 9: 1, 10: 2 },
    right: `E5:s D#5:s | E5:s D#5:s E5:s B4:s D5:s C5:s | A4:e r:s C4:s E4:s A4:s | B4:e r:s E4:s G#4:s B4:s |
            C5:e r:s E4:s E5:s D#5:s | E5:s D#5:s E5:s B4:s D5:s C5:s | A4:e r:s C4:s E4:s A4:s |
            B4:e r:s E4:s C5:s B4:s | A4:q | A4:q.`,
    left: `r:e | r:q. | A2:s E3:s A3:s r:s r:e | E2:s E3:s G#3:s r:s r:e | A2:s E3:s A3:s r:s r:e | r:q. |
           A2:s E3:s A3:s r:s r:e | E2:s E3:s G#3:s r:s r:e | A2:s E3:s A3:s r:s | A2:s E3:s A3:s r:s r:e`,
  },
];

const bars = (line) => line.split('|').map((bar) => bar.trim().split(/\s+/));

function note(token, voice, staff) {
  const [names, length] = token.split(':');
  const rhythm = `<duration>${LENGTHS[length]}</duration><voice>${voice}</voice><type>${TYPES[length[0]]}</type>${
    length.endsWith('.') ? '<dot/>' : ''}<staff>${staff}</staff>`;
  if (names === 'r') return `      <note><rest/>${rhythm}</note>`;
  return names.split('+').map((name, i) => {
    const [, step, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(name);
    const pitch = `<pitch><step>${step}</step>${sharp && '<alter>1</alter>'}<octave>${octave}</octave></pitch>`;
    return `      <note>${i ? '<chord/>' : ''}${pitch}${rhythm}</note>`;
  }).join('\n');
}

const size = (bar) => bar.reduce((sum, token) => sum + LENGTHS[token.split(':')[1]], 0);

for (const song of songs) {
  const right = bars(song.right);
  const left = bars(song.left);
  if (right.length !== left.length) throw new Error(`${song.title}: hands have different numbers of bars`);
  const measures = right.map((bar, i) => {
    const n = i + 1;
    if (size(bar) !== size(left[i])) throw new Error(`${song.title}, bar ${n}: hands have different lengths`);
    const out = [`    <measure number="${song.pickup ? i : n}"${song.pickup && i === 0 ? ' implicit="yes"' : ''}>`];
    const ending = song.endings?.[n];
    const startsRepeat = song.repeatStart === n;
    if (startsRepeat || ending) {
      out.push(`      <barline location="left">${ending ? `<ending number="${ending}" type="start"/>` : ''}${
        startsRepeat ? '<repeat direction="forward"/>' : ''}</barline>`);
    }
    if (i === 0) {
      out.push(`      <attributes><divisions>4</divisions><key><fifths>${song.fifths}</fifths></key><time><beats>${song.time[0]}</beats><beat-type>${song.time[1]}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`);
      out.push(`      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${song.tempo}</per-minute></metronome></direction-type><sound tempo="${song.tempo}"/></direction>`);
    }
    out.push(...bar.map((t) => note(t, 1, 1)));
    out.push(`      <backup><duration>${size(bar)}</duration></backup>`);
    out.push(...left[i].map((t) => note(t, 2, 2)));
    if (song.repeatEnd === n || ending) {
      out.push(`      <barline location="right">${ending ? `<ending number="${ending}" type="stop"/>` : ''}${
        song.repeatEnd === n ? '<repeat direction="backward"/>' : ''}</barline>`);
    }
    out.push('    </measure>');
    return out.join('\n');
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>${song.title}</work-title></work>
  <identification><creator type="composer">${song.composer}</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
${measures.join('\n')}
  </part>
</score-partwise>
`;
  writeFileSync(new URL(`../src/examples/${song.file}.musicxml`, import.meta.url), xml);
}
