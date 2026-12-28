import type { Bar, Hand, Issue, Note, PartInfo, Song } from './types';
import { unfold, type Flow } from './unfold';

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const BEAT_UNITS: Record<string, number> = {
  whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125,
};
const DEFAULT_TEMPO = 100;
/** Grace notes have no written length; each is played this long, just before the beat. */
const GRACE_LENGTH = 0.125;
const EPS = 1e-4;

interface RawNote {
  part: string;
  midi: number;
  step: string;
  alter: number;
  hand: Hand;
  start: number;
  duration: number;
  tieStart: boolean;
  tieStop: boolean;
}

interface Measure {
  number: string;
  implicit: boolean;
  /** Length by the time signature, in quarter notes. */
  nominal: number;
  length: number;
  notes: RawNote[];
  tempos: { at: number; tempo: number }[];
  flow: Flow;
  /** How far each voice reaches and the staves it is written on, for spotting missing music. */
  voices: Map<string, { staves: Set<string>; end: number }>;
}

export class ScoreError extends Error {}

const kids = (el: Element, name: string) => [...el.children].filter((c) => c.tagName === name);
const kid = (el: Element | undefined, name: string) =>
  el && [...el.children].find((c) => c.tagName === name);
const text = (el: Element | undefined, name: string) => kid(el, name)?.textContent?.trim() ?? '';
const num = (value: string | null | undefined, fallback: number) => {
  const n = parseFloat(value ?? '');
  return Number.isFinite(n) ? n : fallback;
};

/** Returns, for each part id, its measures in order, for both MusicXML layouts. */
function measuresByPart(root: Element): Map<string, Element[]> {
  const result = new Map<string, Element[]>();
  if (root.tagName === 'score-partwise') {
    for (const part of kids(root, 'part')) {
      result.set(part.getAttribute('id') ?? '', kids(part, 'measure'));
    }
  } else {
    for (const measure of kids(root, 'measure')) {
      for (const part of kids(measure, 'part')) {
        for (const a of measure.attributes) part.setAttribute(a.name === 'id' ? 'measure-id' : a.name, a.value);
        const id = part.getAttribute('id') ?? '';
        result.set(id, [...(result.get(id) ?? []), part]);
      }
    }
  }
  return result;
}

const staffCount = (measures: Element[]) =>
  Math.max(1, ...measures.flatMap((m) => kids(m, 'attributes')).map((a) => num(text(a, 'staves'), 1)));

/** Picks what a pianist would play: the two-staff part if there is one, otherwise everything. */
function choosePianoParts(parts: Map<string, Element[]>): string[] {
  const twoStaff = [...parts].find(([, measures]) => staffCount(measures) >= 2);
  return twoStaff ? [twoStaff[0]] : [...parts.keys()];
}

function readTempo(el: Element): number | undefined {
  const sound = el.tagName === 'sound' ? el : kid(el, 'sound');
  const fromSound = num(sound?.getAttribute('tempo'), 0);
  if (fromSound > 0) return fromSound;
  for (const type of kids(el, 'direction-type')) {
    const metronome = kid(type, 'metronome');
    const unit = BEAT_UNITS[text(metronome, 'beat-unit')];
    const perMinute = num(text(metronome, 'per-minute').replace(/^\D+/, ''), 0);
    if (metronome && unit && perMinute > 0) {
      const dots = kids(metronome, 'beat-unit-dot').length;
      return perMinute * unit * (2 - 0.5 ** dots);
    }
  }
  return undefined;
}

function readJumps(el: Element, flow: Flow) {
  const sound = el.tagName === 'sound' ? el : kid(el, 'sound');
  if (!sound) return;
  if (sound.hasAttribute('segno')) flow.segno = true;
  if (sound.hasAttribute('coda')) flow.coda = true;
  if (sound.hasAttribute('tocoda')) flow.toCoda = true;
  if (sound.getAttribute('dacapo') === 'yes') flow.daCapo = true;
  if (sound.hasAttribute('dalsegno')) flow.dalSegno = true;
  if (sound.hasAttribute('fine')) flow.fine = true;
}

function readPart({ id, name: partName }: PartInfo, elements: Element[], measures: Measure[]) {
  const staves = staffCount(elements);
  let divisions = 1;
  let nominal = 4;
  let transpose = 0;
  let endings: number[] | undefined;
  const clefs = new Map<number, string>();

  elements.forEach((el, index) => {
    const measure = (measures[index] ??= {
      number: el.getAttribute('number') ?? String(index + 1),
      implicit: el.getAttribute('implicit') === 'yes',
      nominal, length: 0, notes: [], tempos: [], flow: {}, voices: new Map(),
    });
    const { flow } = measure;
    let cursor = 0;
    let chordStart = 0;
    let length = 0;
    let graces: RawNote[][] = [];
    const placeGraces = () => {
      graces.forEach((group, i) => {
        for (const n of group) n.start -= (graces.length - i) * GRACE_LENGTH;
      });
      graces = [];
    };

    for (const item of el.children) {
      switch (item.tagName) {
        case 'attributes': {
          divisions = num(text(item, 'divisions'), divisions) || 1;
          const time = kid(item, 'time');
          if (time) {
            const beats = kids(time, 'beats');
            const types = kids(time, 'beat-type');
            const total = beats.reduce((sum, b, i) => {
              const count = (b.textContent ?? '').split('+').reduce((s, n) => s + num(n, 0), 0);
              return sum + (count * 4) / num(types[i]?.textContent, 4);
            }, 0);
            if (total > 0) nominal = total;
          }
          for (const clef of kids(item, 'clef')) {
            const staff = num(clef.getAttribute('number'), 1);
            if (!clefs.has(staff)) clefs.set(staff, text(clef, 'sign'));
          }
          const shift = kid(item, 'transpose');
          if (shift) transpose = num(text(shift, 'chromatic'), 0) + 12 * num(text(shift, 'octave-change'), 0);
          break;
        }
        case 'backup':
          placeGraces();
          cursor = Math.max(0, cursor - num(text(item, 'duration'), 0) / divisions);
          break;
        case 'forward':
          cursor += num(text(item, 'duration'), 0) / divisions;
          length = Math.max(length, cursor);
          break;
        case 'direction':
        case 'sound': {
          const tempo = readTempo(item);
          const offset = num(text(item, 'offset'), 0) / divisions;
          if (tempo) measure.tempos.push({ at: Math.max(0, cursor + offset), tempo });
          readJumps(item, flow);
          break;
        }
        case 'barline': {
          const repeat = kid(item, 'repeat');
          if (repeat?.getAttribute('direction') === 'forward') flow.repeatStart = true;
          if (repeat?.getAttribute('direction') === 'backward') flow.repeatEnd = num(repeat.getAttribute('times'), 2);
          const ending = kid(item, 'ending');
          if (ending?.getAttribute('type') === 'start') {
            const numbers = (ending.getAttribute('number') ?? '').match(/\d+/g)?.map(Number);
            endings = numbers;
            flow.endings = numbers;
          } else if (ending) {
            flow.endings ??= endings;
            endings = undefined;
          }
          break;
        }
        case 'note': {
          const isChord = !!kid(item, 'chord');
          const isGrace = !!kid(item, 'grace');
          const duration = isGrace ? 0 : num(text(item, 'duration'), 0) / divisions;
          const staff = num(text(item, 'staff'), 1);
          if (!isGrace && !isChord) {
            placeGraces();
            chordStart = cursor;
            cursor += duration;
            length = Math.max(length, cursor);
            const label = staves > 1 ? (staff === 1 ? 'the right hand' : 'the left hand') : partName;
            const key = `${id}/${text(item, 'voice')}`;
            const voice = measure.voices.get(key) ?? { staves: new Set(), end: 0 };
            voice.staves.add(label);
            voice.end = Math.max(voice.end, cursor);
            measure.voices.set(key, voice);
          }
          const pitch = kid(item, 'pitch');
          // Cue notes show what another player does: they take up time but aren't played.
          if (!pitch || kid(item, 'cue')) break;
          const step = text(pitch, 'step');
          const alter = num(text(pitch, 'alter'), 0);
          const midi = Math.round((num(text(pitch, 'octave'), 4) + 1) * 12 + STEPS[step] + alter + transpose);
          if (!Number.isFinite(midi) || midi < 21 || midi > 108) break;
          const ties = kids(item, 'tie').map((t) => t.getAttribute('type'));
          const note: RawNote = {
            part: id, midi,
            // A transposing part's written names would not match the keys.
            step: transpose ? '' : step, alter,
            hand: staves > 1 ? (staff === 1 ? 'right' : 'left') : clefs.get(1) === 'F' ? 'left' : 'right',
            start: isGrace ? cursor : isChord ? chordStart : cursor - duration,
            duration: isGrace ? GRACE_LENGTH : duration,
            tieStart: ties.includes('start'),
            tieStop: ties.includes('stop'),
          };
          if (isGrace) {
            const group = graces.at(-1);
            if (isChord && group) group.push(note);
            else graces.push([note]);
          }
          if (note.duration > 0) measure.notes.push(note);
          break;
        }
      }
    }
    placeGraces();
    if (endings) flow.endings ??= endings;
    measure.nominal = nominal;
    measure.length = Math.max(measure.length, length);
  });
}

const beats = (n: number) => `${+n.toFixed(2)} quarter-note beat${Math.abs(n - 1) < EPS ? '' : 's'}`;

function findIssues(measures: Measure[]): Issue[] {
  const issues: Issue[] = [];
  measures.forEach((m, i) => {
    const add = (message: string) => issues.push({ measure: m.number, message });
    if (m.length > m.nominal + EPS) {
      add(`Has ${beats(m.length)}, but the time signature allows ${beats(m.nominal)}.`);
    } else if (m.length < m.nominal - EPS) {
      // Pickups, and the bars that make up for them around repeats and at the end, are meant to be short.
      const atEdge =
        i === 0 || i === measures.length - 1 || m.implicit || m.flow.repeatStart || m.flow.repeatEnd ||
        m.flow.endings || measures[i - 1].flow.repeatEnd;
      if (!atEdge) add(`Has only ${beats(m.length)} of ${beats(m.nominal)}.`);
    }
    // A line that moves between the hands counts for both of them.
    const reach = new Map<string, number>();
    for (const { staves, end } of m.voices.values()) {
      for (const label of staves) reach.set(label, Math.max(end, reach.get(label) ?? 0));
    }
    for (const [label, end] of reach) {
      if (end < Math.min(m.length, m.nominal) - EPS) add(`Something may be missing: ${label} stops after ${beats(end)}.`);
    }
  });
  return issues;
}

/** Joins tied notes, and makes sure one key is never pressed while it is already down. */
function joinNotes(raw: (RawNote & { source: number })[]): Note[] {
  const notes: Note[] = [];
  const openTies = new Map<string, Note>();
  const lastOnKey = new Map<number, Note>();
  for (const r of raw) {
    const tieKey = `${r.part}/${r.midi}`;
    const open = openTies.get(tieKey);
    // Two voices can hold the same tied note, so the tie may already have been extended by the other.
    if (r.tieStop && open && r.start > open.start && r.start <= open.start + open.duration + EPS) {
      open.duration = Math.max(open.duration, r.start + r.duration - open.start);
      continue;
    }
    const before = lastOnKey.get(r.midi);
    if (before && r.start - before.start < EPS) {
      before.duration = Math.max(before.duration, r.duration);
      if (r.tieStart) openTies.set(tieKey, before);
      continue;
    }
    const { midi, step, alter, hand, start, duration, source } = r;
    const note: Note = { midi, step, alter, hand, start, duration, source, startSec: 0, endSec: 0 };
    notes.push(note);
    lastOnKey.set(midi, note);
    if (r.tieStart) openTies.set(tieKey, note);
  }
  // Trimmed last, because a tie can lengthen a note after a later one has been read.
  const next = new Map<number, Note>();
  for (const note of notes.toReversed()) {
    const after = next.get(note.midi);
    if (after) note.duration = Math.min(note.duration, after.start - note.start);
    next.set(note.midi, note);
  }
  return notes;
}

/** Turns quarter-note positions into seconds, following tempo changes. */
function tempoClock(changes: { at: number; tempo: number }[]) {
  const points: { at: number; sec: number; tempo: number }[] = [];
  for (const { at, tempo } of changes) {
    const last = points.at(-1);
    const sec = last ? last.sec + ((at - last.at) * 60) / last.tempo : 0;
    if (last && at - last.at < EPS) last.tempo = tempo;
    else points.push({ at, sec, tempo });
  }
  return (beat: number) => {
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid].at <= beat) lo = mid;
      else hi = mid - 1;
    }
    return points[lo].sec + ((beat - points[lo].at) * 60) / points[lo].tempo;
  };
}

export function parseMusicXml(xml: string, options: { parts?: string[]; fallbackTitle?: string } = {}): Song {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || !/^score-(partwise|timewise)$/.test(root.tagName)) {
    throw new ScoreError("This file isn't MusicXML that can be read.");
  }

  const elements = measuresByPart(root);
  const parts: PartInfo[] = kids(kid(root, 'part-list') ?? root, 'score-part').map((p, i) => ({
    id: p.getAttribute('id') ?? '',
    name: text(p, 'part-name') || `Part ${i + 1}`,
  }));
  const wanted = options.parts?.filter((id) => elements.has(id));
  const selectedParts = wanted?.length ? wanted : choosePianoParts(elements);

  const measures: Measure[] = [];
  const info = (id: string) => parts.find((p) => p.id === id) ?? { id, name: 'one part' };
  for (const id of selectedParts) readPart(info(id), elements.get(id)!, measures);
  // Tempo and jump marks are often printed only above the top part, even when it isn't shown.
  const others = [...elements.keys()].filter((id) => !selectedParts.includes(id));
  const silent: Measure[] = [];
  for (const id of others) readPart(info(id), elements.get(id)!, silent);
  measures.forEach((m, i) => {
    if (!silent[i]) return;
    if (!m.tempos.length) m.tempos = silent[i].tempos;
    m.flow = { ...silent[i].flow, ...m.flow };
  });

  // The tempo in force at each printed measure, so that jumping back restores it.
  const firstTempo = measures.flatMap((m) => m.tempos)[0]?.tempo;
  let current = firstTempo ?? DEFAULT_TEMPO;
  const tempoAt = measures.map((m) => {
    m.tempos.sort((a, b) => a.at - b.at);
    const atStart = current;
    current = m.tempos.at(-1)?.tempo ?? current;
    return atStart;
  });

  const bars: Bar[] = [];
  const raw: (RawNote & { source: number })[] = [];
  const tempos: { at: number; tempo: number }[] = [];
  let position = 0;
  for (const index of unfold(measures.map((m) => m.flow))) {
    const m = measures[index];
    bars.push({ number: m.number, start: position, startSec: 0, source: index });
    tempos.push({ at: position, tempo: tempoAt[index] });
    for (const t of m.tempos) tempos.push({ at: position + t.at, tempo: t.tempo });
    for (const n of m.notes) raw.push({ ...n, start: Math.max(0, position + n.start), source: index });
    position += m.length;
  }
  if (!raw.length) throw new ScoreError('No notes were found in this file.');
  raw.sort((a, b) => a.start - b.start || a.midi - b.midi);

  const toSec = tempoClock(tempos);
  const notes = joinNotes(raw);
  for (const n of notes) {
    n.startSec = toSec(n.start);
    n.endSec = toSec(n.start + n.duration);
  }
  for (const b of bars) b.startSec = toSec(b.start);

  const creators = kids(kid(root, 'identification') ?? root, 'creator');
  const composer = creators.find((c) => c.getAttribute('type') === 'composer');
  return {
    title: text(kid(root, 'work'), 'work-title') || text(root, 'movement-title') || options.fallbackTitle || 'Untitled',
    composer: composer?.textContent?.trim() ?? '',
    parts, selectedParts, notes, bars,
    sourceMeasures: measures.map((m) => m.number),
    issues: findIssues(measures),
    durationSec: toSec(position),
    tempo: firstTempo ?? DEFAULT_TEMPO,
    tempoIsGuess: firstTempo === undefined,
  };
}
