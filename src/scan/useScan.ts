import { useEffect, useMemo, useRef, useState } from 'react';
import type { Hand } from '../score/types';
import type { Findings } from './check';
import { cropPage } from './crop';
import { findLines, type Line, type Scan } from './lines';
import { correctedScore, fingerprint, readMeasures, type Change, type MeasureReading, type Sound, type Tempo } from './measures';
import { scanPages, ScanError, type Step } from './scanner';

export interface Review {
  scan: Scan;
  changes: Change[];
  unsure: Findings['unsure'];
  /** Speed at the start, once Claude or the person has given one. */
  tempo?: number;
  /** The tempo mark that Claude took the speed from. */
  tempoMark?: { marking: string; numberIsPrinted: boolean };
  /** Printed speeds later in the piece. */
  laterTempos: Tempo[];
  /** Lines that Claude has not compared with the page yet. */
  unchecked: Line[];
}

export interface CheckProgress {
  done: number;
  of: number;
}

const KEY = 'floum.anthropic-key';
const storedKey = () => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};

const scoreOf = ({ scan, changes, tempo, laterTempos }: Review) =>
  correctedScore(scan.xml, changes, [...(tempo ? [{ measure: 0, quarterNotesPerMinute: tempo }] : []), ...laterTempos]);

function merge(review: Review, line: Line, found: Findings): Review {
  const opening = found.tempos.find((t) => t.measure === 0);
  const own = <T extends { measure: number }>(items: T[]) => items.filter((i) => !line.measures.includes(i.measure));
  const byHand = review.changes.filter((c) => c.by === 'you');
  const newOnes = found.changes.filter((c) => !byHand.some((h) => h.id === c.id));
  const byMeasure = (a: { measure: number }, b: { measure: number }) => a.measure - b.measure;
  return {
    ...review,
    // What the person corrected by hand stays.
    changes: [...byHand, ...own(review.changes.filter((c) => c.by === 'claude')), ...newOnes].sort(byMeasure),
    unsure: [...own(review.unsure), ...found.unsure].sort(byMeasure),
    // A speed the person has set stays.
    ...(opening && !review.tempo && { tempo: opening.quarterNotesPerMinute, tempoMark: opening }),
    // Without a number, a later mark such as "Tempo I" says too little to set a speed by.
    laterTempos: [...own(review.laterTempos), ...found.tempos.filter((t) => t.measure > 0 && t.numberIsPrinted)].sort(byMeasure),
    unchecked: review.unchecked.filter((l) => l !== line),
  };
}

/** What is played in a measure once the corrections are applied. */
function handsAfter({ scan, changes }: Review, measure: number): MeasureReading['hands'] {
  const hands = { ...scan.readings[measure].hands };
  for (const { measure: at, replace, status } of changes) {
    if (at === measure && replace && status !== 'undone') hands[replace.hand] = replace.after;
  }
  return hands;
}

/** Holds the scanned pages or the opened song, and what was corrected in it, while the app is open. */
export function useScan(show: (xml: string, title: string, isNew: boolean) => void) {
  const [review, setReview] = useState<Review>();
  const [step, setStep] = useState<Step>();
  const [checking, setChecking] = useState<CheckProgress>();
  const [error, setError] = useState('');
  const [apiKey, setApiKey] = useState(storedKey);
  const [remember, setRemember] = useState(() => !!storedKey());
  const running = useRef<AbortController>(undefined);
  const latest = useRef(review);
  latest.current = review;
  const [past, setPast] = useState<Change[][]>([]);
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [unsaved]);

  const update = (next: Review, isNew = false) => {
    show(scoreOf(next), next.scan.title, isNew);
    setReview(next);
    setUnsaved(true);
  };
  const begin = (scan: Scan): Review => {
    setPast([]);
    setError('');
    review?.scan.pages.forEach((page) => URL.revokeObjectURL(page.url));
    return { scan, changes: [], unsure: [], laterTempos: [], unchecked: findLines(scan.places, scan.pages) };
  };
  /** Makes one change by hand, which can be taken back. */
  const change = (changes: Change[]) => {
    update({ ...review!, changes: changes.toSorted((a, b) => a.measure - b.measure) });
    setPast([...past, review!.changes]);
  };

  /** Returns whether there is a score to show. */
  const read = async (files: File[]): Promise<boolean> => {
    const before = running.current;
    const control = (running.current = new AbortController());
    setError('');
    try {
      const scan = await scanPages(files, setStep, control.signal);
      before?.abort();
      update(begin(scan), true);
      return true;
    } catch (e) {
      if (control.signal.aborted) return false;
      if (!(e instanceof ScanError)) console.error(e);
      setError(e instanceof ScanError ? e.message : 'The scan has no notes that can be played. Try a sharper photo.');
      return false;
    } finally {
      setStep(undefined);
    }
  };

  const check = async () => {
    if (!review) return;
    try {
      if (remember) localStorage.setItem(KEY, apiKey.trim());
      else localStorage.removeItem(KEY);
    } catch {
      // The key still works until the page is closed.
    }
    const control = (running.current = new AbortController());
    const lines = review.unchecked;
    const found: [Line, Findings][] = [];
    let done = 0;
    setError('');
    setChecking({ done, of: lines.length });
    try {
      const { checkScan } = await import('./check');
      await checkScan(review.scan, lines, {
        apiKey: apiKey.trim(), signal: control.signal,
        crop: (area) => cropPage(review.scan.pages[area.page], area),
        onLine: (line, findings) => {
          if (findings) found.push([line, findings]);
          setChecking({ done: ++done, of: lines.length });
        },
      });
      if (found.length < lines.length && !control.signal.aborted) setError('Some lines could not be checked. You can try those again.');
    } catch (e) {
      if (!control.signal.aborted) {
        console.error(e);
        setError(e instanceof Error ? e.message : 'The check stopped unexpectedly.');
      }
    }
    // Applied together, so that a song being played doesn't change under the learner's hands.
    // What the person corrected by hand in the meantime stays, and another song is left alone.
    const now = latest.current;
    if (found.length && now?.scan === review.scan) {
      update(found.reduce((next, [line, findings]) => merge(next, line, findings), now));
      setPast([]);
    }
    setChecking(undefined);
  };

  const removed = review?.changes.filter((c) => !c.replace && c.status !== 'undone').map((c) => c.measure) ?? [];
  /** The scan's measures that are in the song, in order. */
  const played = review?.scan.readings.map((_, i) => i).filter((i) => !removed.includes(i)) ?? [];

  return {
    review, step, played, unsaved, checking, error, apiKey, remember, setApiKey, setRemember, read, check,
    cancel: () => running.current?.abort(),
    /** Closing the scan panel gives up a scan that is under way, but not a check. */
    cancelRead: () => step && running.current?.abort(),
    clearError: () => setError(''),
    /** Starts correcting a song that was opened from a file, which has no pages to compare with. */
    openSong: (xml: string, title: string) => {
      running.current?.abort();
      setReview(begin({ title, xml, pages: [], places: [], readings: readMeasures(xml), unreadPages: [] }));
      setUnsaved(false);
    },
    handsNow: (measure: number) => handsAfter(review!, measure),
    edit: (measure: number, hand: Hand, after: Sound[]) => {
      const before = review!.scan.readings[measure].hands[hand]!;
      const id = `${measure + 1}-${hand}`;
      const others = review!.changes.filter((c) => c.id !== id);
      const same = fingerprint(before) === fingerprint(after);
      change(same ? others : [...others, { id, measure, replace: { hand, before, after }, reason: '', by: 'you', status: 'kept' }]);
    },
    removeMeasure: (measure: number) => change([
      ...review!.changes.filter((c) => c.id !== `${measure + 1}`),
      { id: `${measure + 1}`, measure, reason: 'You removed this measure.', by: 'you', status: 'kept' },
    ]),
    canStepBack: past.length > 0,
    stepBack: () => {
      update({ ...review!, changes: past.at(-1)! });
      setPast(past.slice(0, -1));
    },
    saved: () => setUnsaved(false),
    reopen: () => review && update(review, true),
    decide: (id: string, status: Change['status']) =>
      change(review!.changes.map((c) => (c.id === id ? { ...c, status } : c))),
    keepAll: () =>
      review && setReview({ ...review, changes: review.changes.map((c) => (c.status === 'new' ? { ...c, status: 'kept' } : c)) }),
    settle: (index: number) => review && setReview({ ...review, unsure: review.unsure.filter((_, i) => i !== index) }),
    setTempo: (tempo: number) => review && update({ ...review, tempo, tempoMark: undefined }),
  };
}

export type ScanState = ReturnType<typeof useScan>;

/** The line a measure is printed on, for showing its picture. */
export function useLines(scan: Scan) {
  return useMemo(() => findLines(scan.places, scan.pages), [scan]);
}
