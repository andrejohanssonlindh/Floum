import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Hand } from '../score/types';
import { areaOf, type Area, type Line, type Scan } from './lines';
import { fingerprint, midiOf, type Change, type MeasureReading, type Sound, type Tempo } from './measures';
import { fromFraction, toFraction } from './ticks';

const MODEL = 'claude-opus-5-6';
const LINES_AT_ONCE = 3;

const Answer = z.object({
  corrections: z.array(z.object({
    bar: z.number().int(),
    hand: z.enum(['right', 'left']),
    notes: z.array(z.object({
      start: z.string(),
      length: z.string(),
      pitches: z.array(z.string()),
      tie: z.enum(['none', 'start', 'stop', 'both']),
    })),
    reason: z.string(),
  })),
  barsNotOnPage: z.array(z.number().int()),
  unsure: z.array(z.object({ bar: z.number().int(), question: z.string() })),
  tempos: z.array(z.object({
    bar: z.number().int(),
    marking: z.string(),
    quarterNotesPerMinute: z.number(),
    numberIsPrinted: z.boolean(),
  })),
});
export type Answer = z.infer<typeof Answer>;

const INSTRUCTIONS = `You proofread piano sheet music that a scanning program has read. You get pictures of one line of music and the program's reading of each bar. Compare every bar with the pictures, note by note, and report the bars where the reading would make a learner play something wrong.

How notes are written, in the reading and in your answer:
- Positions and lengths are in quarter notes from the start of the bar, as whole numbers or fractions such as "1/2", "4/3" or "7/4". An eighth-note triplet has lengths of "1/3".
- Pitches are the sounding ones, such as "F#4", "Bb3" or "C##5", where C4 is middle C. The key signature, accidentals earlier in the bar, clef changes and 8va lines are already applied.
- "right" is the upper staff and "left" the lower one, whichever hand plays.
- A tie is "start" when the note is held into a later note of the same pitch, "stop" when it continues an earlier one, and "both" when it does both.
- Grace notes, ornaments, fingering, dynamics and slurs are not in the reading. Don't report them.

The program's usual mistakes:
- Double sharps, and naturals or accidentals that still apply from earlier in the bar.
- Triplets and other tuplets without a printed number, and duplets.
- A clef change it missed, which makes a run of notes wrong by the same distance.
- Notes of one voice written across both staves, left out or put in the wrong staff.
- Two voices on one staff, where one is dropped or shifted.
- Very high or low notes on ledger lines.
- A bar that isn't there, or a page's bar left out.
Most of its mistakes still add up to a full bar, so the lengths adding up proves nothing. Most bars are right, though: report only what you can see in the pictures, not what you remember of the piece.

What to answer:
- corrections: for each wrong staff of a bar, everything that staff plays in that bar, not only the notes that change. Include rests as notes with no pitches, so that the bar is filled. Leave notes empty if the staff has nothing in that bar. The reason is one short sentence for the learner, for example "The third beat is a triplet."
- barsNotOnPage: bars in the reading that match nothing in the pictures.
- unsure: bars that look wrong but that you can't settle, or that are missing from the reading, with a short question for the learner. Don't also correct those.
- tempos: tempo marks printed above this line that hold from that bar on. Give the marking as printed and the speed in quarter notes per minute. When no number is printed, set numberIsPrinted to false and give a usual speed for the marking and the style of the piece. Leave out gradual changes such as "rit.", and small numbers that are bar numbers or fingering.
Leave a list empty when there is nothing to report.`;

const describe = (s: Sound) =>
  `${toFraction(s.start)} ${s.pitches.join('+') || 'rest'} for ${toFraction(s.length)}${s.tie === 'none' ? '' : ` (tie ${s.tie})`}`;

const keyName = (fifths: number) => {
  const count = Math.abs(fifths);
  return count ? `${count} ${fifths > 0 ? 'sharp' : 'flat'}${count > 1 ? 's' : ''}` : 'no sharps or flats';
};

function describeMeasure(m: MeasureReading, index: number): string {
  const hands = Object.entries(m.hands).map(([hand, sounds]) => `  ${hand}: ${sounds.map(describe).join(', ') || 'nothing'}`);
  return [`Bar ${index + 1} (${m.time}, ${keyName(m.key)})`, ...hands].join('\n');
}

export interface Picture {
  label: string;
  area: Area;
}

/** The whole line for the clefs and signatures, then each half of it larger. */
export function picturesOf(line: Line, scan: Scan): Picture[] {
  const { measures, area } = line;
  const [first, last] = [measures[0], measures.at(-1)!];
  const pictures = [{ label: 'The whole line. Its edges can show parts of the lines above and below.', area }];
  if (measures.length > 1) {
    const middle = first + Math.ceil(measures.length / 2);
    for (const [from, to] of [[first, middle - 1], [middle, last]]) {
      pictures.push({
        label: from === to ? `Bar ${from + 1} larger.` : `Bars ${from + 1} to ${to + 1} larger.`,
        area: areaOf(line, scan.places, from, to),
      });
    }
  }
  return pictures;
}

export function describeLine(line: Line, scan: Scan): string {
  const first = line.measures[0];
  const before = scan.readings[first - 1];
  return [
    `The program's reading of this line, bars ${first + 1} to ${line.measures.at(-1)! + 1}:`,
    ...line.measures.map((i) => describeMeasure(scan.readings[i], i)),
    ...(before ? ['', 'The bar before this line, only so that you can follow ties:', describeMeasure(before, first - 1)] : []),
  ].join('\n');
}

export interface Findings {
  changes: Change[];
  unsure: { measure: number; question: string }[];
  tempos: (Tempo & { marking: string; numberIsPrinted: boolean })[];
}

/** Turns an answer into changes, and drops whatever doesn't hold together as music. */
export function readAnswer(answer: Answer, line: Line, scan: Scan): Findings {
  const findings: Findings = { changes: [], unsure: [], tempos: [] };
  const inLine = (bar: number) => line.measures.includes(bar - 1);
  const gone = new Set(answer.barsNotOnPage.filter(inLine));
  for (const bar of gone) {
    findings.changes.push({ id: `${bar}`, measure: bar - 1, reason: 'This measure is not on the page.', by: 'claude', status: 'new' });
  }
  const seen = new Set<string>();
  for (const { bar, hand, notes, reason } of answer.corrections) {
    const reading = scan.readings[bar - 1];
    const before = inLine(bar) ? reading.hands[hand as Hand] : undefined;
    const id = `${bar}-${hand}`;
    if (!before || gone.has(bar) || seen.has(id)) continue;
    seen.add(id);
    const after = notes.map((n) => ({ start: fromFraction(n.start), length: fromFraction(n.length), pitches: n.pitches, tie: n.tie }));
    const makesSense = after.every((n): n is Sound =>
      n.start !== undefined && !!n.length && n.pitches.every((p) => midiOf(p) !== undefined));
    const end = (sounds: Sound[]) => Math.max(0, ...sounds.map((s) => s.start + s.length));
    if (!makesSense || end(after) > Math.max(reading.nominal, end(before))) {
      findings.unsure.push({ measure: bar - 1, question: `Claude found a mistake here but could not write it out: ${reason}` });
    } else if (fingerprint(before) !== fingerprint(after)) {
      findings.changes.push({ id, measure: bar - 1, replace: { hand: hand as Hand, before, after }, reason, by: 'claude', status: 'new' });
    }
  }
  for (const { bar, question } of answer.unsure) if (inLine(bar)) findings.unsure.push({ measure: bar - 1, question });
  for (const { bar, quarterNotesPerMinute, marking, numberIsPrinted } of answer.tempos) {
    if (inLine(bar) && quarterNotesPerMinute >= 20 && quarterNotesPerMinute <= 400) {
      findings.tempos.push({ measure: bar - 1, quarterNotesPerMinute: Math.round(quarterNotesPerMinute), marking, numberIsPrinted });
    }
  }
  return findings;
}

/** A problem that would stop every line alike, so there is no use in going on. */
export class CheckError extends Error {}

function explain(error: unknown): CheckError | undefined {
  if (error instanceof Anthropic.AuthenticationError) return new CheckError("Anthropic didn't accept this key. Check that you copied all of it.");
  if (error instanceof Anthropic.PermissionDeniedError) return new CheckError("This key isn't allowed to use Claude Opus 5.6.");
  if (error instanceof Anthropic.BadRequestError) return new CheckError(`Anthropic refused the request: ${error.message}`);
  if (error instanceof Anthropic.APIConnectionError) return new CheckError('Anthropic could not be reached. Check your internet connection.');
  return undefined;
}

interface Options {
  apiKey: string;
  signal: AbortSignal;
  /** Cuts an area out of a page, as base64 JPEG. */
  crop: (area: Area) => Promise<string>;
  onLine: (line: Line, findings: Findings | undefined) => void;
}

/**
 * Has Claude compare each line with its picture. The key goes from this browser to Anthropic and
 * nowhere else. A line that fails is reported without findings, and the others go on.
 */
export async function checkScan(scan: Scan, lines: Line[], { apiKey, signal, crop, onLine }: Options): Promise<void> {
  // Allowed because the key belongs to the person using this browser. The app never ships one.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const stop = new AbortController();
  const either = AbortSignal.any([signal, stop.signal]);

  const checkLine = async (line: Line): Promise<Findings | undefined> => {
    const pictures: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const { label, area } of picturesOf(line, scan)) {
      pictures.push(
        { type: 'text', text: label },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await crop(area) } },
      );
    }
    const message = await client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: betaZodOutputFormat(Answer) },
      system: INSTRUCTIONS,
      messages: [{ role: 'user', content: [...pictures, { type: 'text', text: describeLine(line, scan) }] }],
    }, { signal: either }).finalMessage();
    if (message.stop_reason !== 'end_turn' || !message.parsed_output) return undefined;
    return readAnswer(message.parsed_output, line, scan);
  };

  const waiting = [...lines];
  const work = async () => {
    for (let line = waiting.shift(); line; line = waiting.shift()) {
      try {
        onLine(line, await checkLine(line));
      } catch (error) {
        if (either.aborted) throw error;
        const general = explain(error);
        if (general) {
          stop.abort();
          throw general;
        }
        console.error(error);
        onLine(line, undefined);
      }
    }
  };
  const results = await Promise.allSettled(Array.from({ length: LINES_AT_ONCE }, work));
  if (signal.aborted) return;
  const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (failures.length) throw failures.find((e) => e instanceof CheckError) ?? failures[0];
}
