import { unzipSync } from 'fflate';
import { ScoreError } from './musicxml';

const MAX_BYTES = 50_000_000;

function decode(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

/** Reads plain MusicXML (.musicxml, .xml) or the zipped form (.mxl) into XML text. */
export function scoreText(bytes: Uint8Array): string {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) return decode(bytes);

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.(xml|musicxml)$/i.test(f.name) && f.originalSize < MAX_BYTES });
  } catch {
    throw new ScoreError('This .mxl file is damaged and could not be opened.');
  }
  const container = files['META-INF/container.xml'];
  const named = container && /full-path\s*=\s*["']([^"']+)["']/.exec(decode(container))?.[1];
  const path = named && files[named] ? named : Object.keys(files).find((name) => !name.startsWith('META-INF/'));
  if (!path) throw new ScoreError('There is no score inside this .mxl file.');
  return decode(files[path]);
}
