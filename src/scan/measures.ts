import type { Hand } from '../score/types';
import { TICKS } from './ticks';

export type Tie = 'none' | 'start' | 'stop' | 'both';

/** Notes struck together, or a rest when there are no pitches. Positions are in ticks. */
export interface Sound {
  start: number;
  length: number;
  /** Like "F#4" or "Bb3": the sounding pitch, with the key signature applied. */
  pitches: string[];
  tie: Tie;
}

export interface MeasureReading {
  number: string;
  /** Length by the time signature, in ticks. */
  nominal: number;
  time: string;
  /** Sharps when positive, flats when negative. */
  key: number;
  hands: Partial<Record<Hand, Sound[]>>;
}

export interface Change {
  id: string;
  /** Index of the measure in the scan as homr read it. */
  measure: number;
  /** Undefined removes the measure, for one that isn't on the page. */
  replace?: { hand: Hand; before: Sound[]; after: Sound[] };
  reason: string;
  by: 'claude' | 'you';
  status: 'new' | 'kept' | 'undone';
}

const kids = (el: Element, name: string) => [...el.children].filter((c) => c.tagName === name);
const text = (el: Element | undefined, name: string) => (el ? kids(el, name)[0]?.textContent?.trim() ?? '' : '');

const ALTERS: Record<string, string> = { '-2': 'bb', '-1': 'b', '0': '', '1': '#', '2': '##' };
const PITCH = /^([A-G])(##|bb|#|b)?(-?\d)$/;

export function midiOf(pitch: string): number | undefined {
  const match = PITCH.exec(pitch);
  if (!match) return undefined;
  const alter = Number(Object.keys(ALTERS).find((k) => ALTERS[k] === (match[2] ?? '')));
  const midi = 12 * (Number(match[3]) + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]]! + alter;
  return midi >= 21 && midi <= 108 ? midi : undefined;
}

const NAMES = {
  sharps: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  flats: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'],
};

/** Names a key the way the key signature would, with sharps or with flats. */
export const pitchOfKey = (midi: number, fifths: number) =>
  `${NAMES[fifths < 0 ? 'flats' : 'sharps'][midi % 12]}${Math.floor(midi / 12) - 1}`;

export function parseScore(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

/** Where one hand is written: a whole part, or one of the two staves of a part. */
interface Staff {
  hand: Hand;
  measures: Element[];
  staff?: number;
}

/**
 * Finds the piano's staves. When homr misses the brace that joins them, it writes them as two
 * parts of one staff each, below any other instruments.
 */
function pianoStaves(doc: Document): Staff[] {
  const parts = kids(doc.documentElement, 'part').map((part) => kids(part, 'measure'));
  const attributes = (measures: Element[]) => measures.flatMap((m) => kids(m, 'attributes'));
  const piano = parts.find((measures) => attributes(measures).some((a) => Number(text(a, 'staves')) > 1));
  if (piano) return [{ hand: 'right', measures: piano, staff: 1 }, { hand: 'left', measures: piano, staff: 2 }];
  if (parts.length > 1) return parts.slice(-2).map((measures, i) => ({ hand: i ? 'left' : 'right', measures }));
  const clef = attributes(parts[0]).flatMap((a) => kids(a, 'clef'))[0];
  return [{ hand: text(clef, 'sign') === 'F' ? 'left' : 'right', measures: parts[0] }];
}

interface Item {
  el: Element;
  at: number;
  length: number;
  isNote: boolean;
  isChord: boolean;
  isGrace: boolean;
  staff: number;
}

/** Lists what a measure holds, each with its position, in place of MusicXML's back and forward steps. */
function itemsOf(measure: Element, divisions: number): { items: Item[]; divisions: number } {
  const items: Item[] = [];
  let cursor = 0;
  let chordStart = 0;
  for (const el of measure.children) {
    if (el.tagName === 'attributes') divisions = Number(text(el, 'divisions')) || divisions;
    const length = Math.round((Number(text(el, 'duration')) * TICKS) / divisions) || 0;
    if (el.tagName === 'backup') cursor = Math.max(0, cursor - length);
    else if (el.tagName === 'forward') cursor += length;
    else {
      const isNote = el.tagName === 'note';
      const isChord = isNote && kids(el, 'chord').length > 0;
      const isGrace = isNote && kids(el, 'grace').length > 0;
      if (isNote && !isChord) chordStart = cursor;
      items.push({
        el, at: isNote ? chordStart : cursor, length: isNote && !isGrace ? length : 0,
        isNote, isChord, isGrace, staff: Number(text(el, 'staff')) || 1,
      });
      if (isNote && !isChord && !isGrace) cursor += length;
    }
  }
  return { items, divisions };
}

function pitchOf(note: Element): string | undefined {
  const pitch = kids(note, 'pitch')[0];
  return pitch && `${text(pitch, 'step')}${ALTERS[String(Number(text(pitch, 'alter')))] ?? ''}${text(pitch, 'octave')}`;
}

function tieOf(note: Element): Tie {
  const types = kids(note, 'tie').map((t) => t.getAttribute('type'));
  if (types.includes('start')) return types.includes('stop') ? 'both' : 'start';
  return types.includes('stop') ? 'stop' : 'none';
}

const order = (a: Sound, b: Sound) => a.start - b.start || b.length - a.length || (midiOf(b.pitches[0]) ?? 0) - (midiOf(a.pitches[0]) ?? 0);

/** Reads every measure of the piano's staves. Grace notes are left out. */
export function readMeasures(xml: string): MeasureReading[] {
  const readings: MeasureReading[] = [];
  for (const { hand, measures, staff } of pianoStaves(parseScore(xml))) {
    let divisions = 1;
    let nominal = 4 * TICKS;
    let time = '4/4';
    let key = 0;
    measures.forEach((measure, i) => {
      const read = itemsOf(measure, divisions);
      divisions = read.divisions;
      for (const attributes of kids(measure, 'attributes')) {
        const signature = kids(attributes, 'time')[0];
        const [beats, type] = [Number(text(signature, 'beats')), Number(text(signature, 'beat-type'))];
        if (beats && type) {
          nominal = (beats * 4 * TICKS) / type;
          time = `${beats}/${type}`;
        }
        const fifths = text(kids(attributes, 'key')[0], 'fifths');
        if (fifths) key = Number(fifths);
      }
      const sounds: Sound[] = [];
      let struck: Sound[] = [];
      for (const item of read.items) {
        if (!item.isNote || item.isGrace || !item.length || (staff && item.staff !== staff)) continue;
        const pitch = pitchOf(item.el);
        const tie = tieOf(item.el);
        if (!item.isChord) struck = [];
        const together = pitch && struck.find((s) => s.start === item.at && s.length === item.length && s.tie === tie);
        if (together) together.pitches.push(pitch);
        else {
          const sound: Sound = { start: item.at, length: item.length, pitches: pitch ? [pitch] : [], tie };
          struck.push(sound);
          sounds.push(sound);
        }
      }
      readings[i] ??= { number: measure.getAttribute('number') ?? '', nominal, time, key, hands: {} };
      readings[i].hands[hand] = sounds.sort(order);
    });
  }
  return readings;
}

/** What a sound amounts to for playing, for telling whether two readings differ. */
export function fingerprint(sounds: Sound[]): string {
  return sounds
    .flatMap((s) => s.pitches.map((p) => [s.start, midiOf(p), s.length, s.tie].join(' ')))
    .sort()
    .join('\n');
}

const TYPES: [number, string][] = [
  [4, 'whole'], [2, 'half'], [1, 'quarter'], [1 / 2, 'eighth'], [1 / 4, '16th'], [1 / 8, '32nd'], [1 / 16, '64th'],
];

/** The printed form of a length, where it has a plain one. Notation apps work the others out themselves. */
function noteType(length: number): { type: string; dots: number; triplet: boolean } | undefined {
  for (const triplet of [false, true]) {
    for (const [quarters, type] of TYPES) {
      const plain = quarters * TICKS * (triplet ? 2 / 3 : 1);
      if (length === plain) return { type, dots: 0, triplet };
      if (length === plain * 1.5 && !triplet) return { type, dots: 1, triplet };
    }
  }
  return undefined;
}

function add(parent: Element, name: string, content?: string | number): Element {
  const child = parent.ownerDocument.createElement(name);
  if (content !== undefined) child.textContent = String(content);
  parent.append(child);
  return child;
}

function noteElements(doc: Document, sound: Sound, voice: number, staff: number | undefined): Element[] {
  return (sound.pitches.length ? sound.pitches : [undefined]).map((name, i) => {
    const note = doc.createElement('note');
    if (i) add(note, 'chord');
    if (name) {
      const [, step, sign, octave] = PITCH.exec(name)!;
      const pitch = add(note, 'pitch');
      add(pitch, 'step', step);
      const alter = Object.keys(ALTERS).find((k) => ALTERS[k] === (sign ?? ''));
      if (alter !== '0') add(pitch, 'alter', alter);
      add(pitch, 'octave', octave);
    } else {
      add(note, 'rest');
    }
    add(note, 'duration', sound.length);
    const ties = name ? (['stop', 'start'] as const).filter((t) => sound.tie === t || sound.tie === 'both') : [];
    for (const type of ties) add(note, 'tie').setAttribute('type', type);
    add(note, 'voice', voice);
    const printed = noteType(sound.length);
    if (printed) {
      add(note, 'type', printed.type);
      for (let d = 0; d < printed.dots; d++) add(note, 'dot');
      if (printed.triplet) {
        const ratio = add(note, 'time-modification');
        add(ratio, 'actual-notes', 3);
        add(ratio, 'normal-notes', 2);
      }
    }
    if (staff) add(note, 'staff', staff);
    if (ties.length) {
      const notations = add(note, 'notations');
      for (const type of ties) add(notations, 'tied').setAttribute('type', type);
    }
    return note;
  });
}

/** Writes one hand of a measure anew and leaves the rest as it was. Expects divisions to be TICKS. */
function replaceHand(measure: Element, staff: number | undefined, sounds: Sound[]) {
  const doc = measure.ownerDocument;
  const { items } = itemsOf(measure, TICKS);
  const out: Element[] = [];
  let cursor = 0;
  const moveTo = (at: number) => {
    if (at === cursor) return;
    const step = doc.createElement(at < cursor ? 'backup' : 'forward');
    add(step, 'duration', Math.abs(at - cursor));
    out.push(step);
    cursor = at;
  };

  let end = 0;
  let chordKept = false;
  const closing: Element[] = [];
  for (const item of items) {
    if (item.el.tagName === 'barline' && item.el.getAttribute('location') !== 'left') {
      closing.push(item.el);
      continue;
    }
    if (item.isNote) {
      if (!item.isChord) chordKept = false;
      if (!item.isGrace && (!staff || item.staff === staff)) continue;
      // The first note of this chord may have been in the hand that is written anew.
      if (item.isChord && !chordKept) kids(item.el, 'chord')[0].remove();
    }
    if (!item.isNote || !item.isChord || !chordKept) moveTo(item.at);
    out.push(item.el);
    if (item.isNote) {
      if (!item.isChord || !chordKept) cursor += item.length;
      chordKept = true;
    }
    end = Math.max(end, cursor);
  }

  const firstVoice = staff === 2 ? 5 : 1;
  const voiceEnds: number[] = [];
  const voices: Sound[][] = [];
  for (const sound of sounds.toSorted(order)) {
    let v = voiceEnds.findIndex((e) => e <= sound.start);
    if (v < 0) v = voiceEnds.length;
    voiceEnds[v] = sound.start + sound.length;
    (voices[v] ??= []).push(sound);
  }
  voices.forEach((voice, v) => {
    for (const sound of voice) {
      moveTo(sound.start);
      out.push(...noteElements(doc, sound, firstVoice + v, staff));
      cursor += sound.length;
      end = Math.max(end, cursor);
    }
  });
  moveTo(end);
  measure.replaceChildren(...out, ...closing);
}

/** Gives the whole score the same fine time grid, so that any corrected length fits. */
function useTicks(doc: Document) {
  for (const part of kids(doc.documentElement, 'part')) {
    let divisions = 1;
    for (const measure of kids(part, 'measure')) {
      for (const el of measure.children) {
        const own = el.tagName === 'attributes' ? kids(el, 'divisions')[0] : undefined;
        if (own) {
          divisions = Number(own.textContent) || divisions;
          own.textContent = String(TICKS);
        }
        for (const name of ['duration', 'offset']) {
          const value = kids(el, name)[0];
          if (value) value.textContent = String(Math.round((Number(value.textContent) * TICKS) / divisions));
        }
      }
    }
  }
}

export interface Tempo {
  /** Index of the measure it starts in. */
  measure: number;
  quarterNotesPerMinute: number;
}

/** A speed that is already written here would win over the new one. */
function removeTempo(el: Element) {
  if (el.tagName === 'sound') el.removeAttribute('tempo');
  if (el.tagName !== 'direction') return;
  for (const sound of kids(el, 'sound')) sound.removeAttribute('tempo');
  const types = kids(el, 'direction-type');
  const marks = types.filter((type) => kids(type, 'metronome').length);
  if (marks.length && marks.length === types.length) el.remove();
  else for (const mark of marks) mark.remove();
}

/** Applies the changes that haven't been undone, and the tempos, to the score as homr read it. */
export function correctedScore(xml: string, changes: Change[], tempos: Tempo[]): string {
  const doc = parseScore(xml);
  useTicks(doc);
  const staves = pianoStaves(doc);

  for (const { measure, quarterNotesPerMinute } of tempos) {
    const target = staves[0].measures[measure];
    if (!target) continue;
    for (const { el, at } of itemsOf(target, TICKS).items) if (!at) removeTempo(el);
    const sound = doc.createElement('sound');
    sound.setAttribute('tempo', String(quarterNotesPerMinute));
    const attributes = kids(target, 'attributes')[0];
    if (attributes) attributes.after(sound);
    else target.prepend(sound);
  }

  const applied = changes.filter((c) => c.status !== 'undone');
  for (const { measure, replace } of applied) {
    const place = staves.find((s) => s.hand === replace?.hand);
    if (replace && place) replaceHand(place.measures[measure], place.staff, replace.after);
  }
  for (const part of kids(doc.documentElement, 'part')) {
    const all = kids(part, 'measure');
    for (const { measure, replace } of applied) {
      const extra = all[measure];
      if (replace || !extra) continue;
      // A clef, key or time that starts here also holds for the measures that follow.
      const next = all.slice(measure + 1).find((m) => m.parentNode);
      const attributes = kids(extra, 'attributes');
      if (next) next.prepend(...attributes, ...kids(extra, 'sound'));
      extra.remove();
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
