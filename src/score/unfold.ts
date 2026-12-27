/** The marks in one measure that decide which measure is played next. */
export interface Flow {
  repeatStart?: boolean;
  /** Total number of times the repeated passage is played. */
  repeatEnd?: number;
  /** Numbers of the first/second ending this measure sits under. */
  endings?: number[];
  segno?: boolean;
  coda?: boolean;
  toCoda?: boolean;
  daCapo?: boolean;
  dalSegno?: boolean;
  fine?: boolean;
}

const MAX_BARS = 10_000;

function lastEnding(flow: Flow[], i: number): number {
  let from = i;
  let to = i;
  while (flow[from - 1]?.endings) from--;
  while (flow[to + 1]?.endings) to++;
  return Math.max(...flow.slice(from, to + 1).flatMap((m) => m.endings ?? []));
}

/** Writes out repeats, endings and D.C./D.S. jumps as a list of measure indexes. */
export function unfold(flow: Flow[]): number[] {
  const order: number[] = [];
  let i = 0;
  let sectionStart = 0;
  let pass = 1;
  let jumped = false;

  while (i < flow.length && order.length < MAX_BARS) {
    const m = flow[i];
    if (m.repeatStart && i !== sectionStart) {
      sectionStart = i;
      pass = 1;
    }
    // After a D.C. or D.S. jump, repeats are skipped and only the last ending is played.
    if (m.endings && !m.endings.includes(jumped ? lastEnding(flow, i) : pass)) {
      i++;
      continue;
    }
    order.push(i);

    if (jumped && m.fine) break;
    if (jumped && m.toCoda) {
      const coda = flow.findIndex((f, k) => f.coda && k > i);
      if (coda > 0) {
        i = coda;
        continue;
      }
    }
    if (m.repeatEnd && !jumped) {
      const passes = m.endings ? Math.max(m.repeatEnd, lastEnding(flow, i)) : m.repeatEnd;
      if (pass < passes) {
        pass++;
        i = sectionStart;
        continue;
      }
    }
    if (!jumped && (m.daCapo || m.dalSegno)) {
      jumped = true;
      i = m.dalSegno ? Math.max(0, flow.findIndex((f) => f.segno)) : 0;
      continue;
    }
    if ((m.repeatEnd || m.endings) && !flow[i + 1]?.endings) {
      sectionStart = i + 1;
      pass = 1;
    }
    i++;
  }
  return order;
}
