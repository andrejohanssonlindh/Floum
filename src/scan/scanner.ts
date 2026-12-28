import { readMeasures } from './measures';
import type { Place, Scan } from './lines';

/** Where the scanning server is. By default, the address that serves the app. */
const SERVER = (import.meta.env.VITE_SCAN_URL ?? 'api').replace(/\/$/, '');

export class ScanError extends Error {}

export type Step =
  | { type: 'sending' }
  | { type: 'waiting' }
  | { type: 'page'; page: number; of: number };

type Message =
  | Step
  | { type: 'busy' }
  | { type: 'error'; message: string }
  | {
      type: 'done'; musicxml: string; measures: Place[]; unreadPages: number[];
      pages: { width: number; height: number; jpeg: string }[];
    };

export async function scannerReady(): Promise<boolean> {
  try {
    const answer = await fetch(`${SERVER}/health`);
    return answer.ok && 'scanner' in (await answer.json());
  } catch {
    return false;
  }
}

async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // Pieces are joined only at a line's end, because the last line holds all the pages.
    const [first, ...more] = value.split('\n');
    rest.push(first);
    for (const piece of more) {
      yield rest.join('');
      rest = [piece];
    }
  }
}

const CUT_OFF = 'The connection to the scanner was lost. Keep the app open while it reads, and try again.';

export async function scanPages(files: File[], onStep: (step: Step) => void, signal: AbortSignal): Promise<Scan> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  onStep({ type: 'sending' });
  try {
    const answer = await fetch(`${SERVER}/scan`, { method: 'POST', body: form, signal });
    if (!answer.ok || !answer.body) {
      const detail: unknown = await answer.json().then((a) => a.detail, () => undefined);
      throw new ScanError(typeof detail === 'string' ? detail : 'The scanner could not take these pages.');
    }
    for await (const row of linesOf(answer.body)) {
      const message = JSON.parse(row) as Message;
      if (message.type === 'error') throw new ScanError(message.message);
      if (message.type === 'done') {
        const pages = await Promise.all(message.pages.map(async ({ width, height, jpeg }) => {
          const picture = await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob();
          return { width, height, url: URL.createObjectURL(picture) };
        }));
        return {
          title: 'Scanned music',
          xml: message.musicxml, pages, places: message.measures,
          readings: readMeasures(message.musicxml), unreadPages: message.unreadPages,
        };
      }
      if (message.type !== 'busy') onStep(message);
    }
  } catch (error) {
    if (error instanceof ScanError || signal.aborted) throw error;
    console.error(error);
    throw new ScanError(CUT_OFF);
  }
  throw new ScanError(CUT_OFF);
}
