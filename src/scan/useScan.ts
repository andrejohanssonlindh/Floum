import { useMemo, useRef, useState } from 'react';
import type { Findings } from './check';
import { cropPage } from './crop';
import { findLines, type Line, type Scan } from './lines';
import { correctedScore, type Change, type Tempo } from './measures';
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
  const byMeasure = (a: { measure: number }, b: { measure: number }) => a.measure - b.measure;
  return {
    ...review,
    changes: [...own(review.changes), ...found.changes].sort(byMeasure),
    unsure: [...own(review.unsure), ...found.unsure].sort(byMeasure),
    // A speed the person has set stays.
    ...(opening && !review.tempo && { tempo: opening.quarterNotesPerMinute, tempoMark: opening }),
    // Without a number, a later mark such as "Tempo I" says too little to set a speed by.
    laterTempos: [...own(review.laterTempos), ...found.tempos.filter((t) => t.measure > 0 && t.numberIsPrinted)].sort(byMeasure),
    unchecked: review.unchecked.filter((l) => l !== line),
  };
}

/** Holds the scanned pages, and what was corrected in them, while the app is open. */
export function useScan(show: (xml: string, isNew: boolean) => void) {
  const [review, setReview] = useState<Review>();
  const [step, setStep] = useState<Step>();
  const [checking, setChecking] = useState<CheckProgress>();
  const [error, setError] = useState('');
  const [apiKey, setApiKey] = useState(storedKey);
  const [remember, setRemember] = useState(() => !!storedKey());
  const running = useRef<AbortController>(undefined);

  const update = (next: Review, isNew = false) => {
    show(scoreOf(next), isNew);
    setReview(next);
  };

  /** Returns whether there is a score to show. */
  const read = async (files: File[]): Promise<boolean> => {
    const control = (running.current = new AbortController());
    setError('');
    try {
      const scan = await scanPages(files, setStep, control.signal);
      update({ scan, changes: [], unsure: [], laterTempos: [], unchecked: findLines(scan.places, scan.pages) }, true);
      review?.scan.pages.forEach((page) => URL.revokeObjectURL(page.url));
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
    let next = review;
    let done = 0;
    setError('');
    setChecking({ done, of: lines.length });
    try {
      const { checkScan } = await import('./check');
      await checkScan(review.scan, lines, {
        apiKey: apiKey.trim(), signal: control.signal,
        crop: (area) => cropPage(review.scan.pages[area.page], area),
        onLine: (line, found) => {
          if (found) next = merge(next, line, found);
          setChecking({ done: ++done, of: lines.length });
        },
      });
      if (next.unchecked.length && !control.signal.aborted) setError('Some lines could not be checked. You can try those again.');
    } catch (e) {
      if (!control.signal.aborted) {
        console.error(e);
        setError(e instanceof Error ? e.message : 'The check stopped unexpectedly.');
      }
    }
    // Applied together, so that a song being played doesn't change under the learner's hands.
    if (next !== review) update(next);
    setChecking(undefined);
  };

  return {
    review, step, checking, error, apiKey, remember, setApiKey, setRemember, read, check,
    cancel: () => running.current?.abort(),
    /** Closing the scan panel gives up a scan that is under way, but not a check. */
    cancelRead: () => step && running.current?.abort(),
    clearError: () => setError(''),
    reopen: () => review && update(review, true),
    decide: (id: string, status: Change['status']) =>
      review && update({ ...review, changes: review.changes.map((c) => (c.id === id ? { ...c, status } : c)) }),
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
