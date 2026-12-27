import type { Hand, Note, Song } from '../score/types';
import { keyRange, layoutKeys, type Key } from './keys';

/** How many seconds of music fit above the keyboard. */
const VISIBLE_SEC = 3.6;
const ACCIDENTALS: Record<string, string> = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

const COLORS = [
  'stage', 'lane', 'line', 'faint', 'felt', 'key-white', 'key-black', 'key-edge', 'key-text',
  'right', 'right-dark', 'right-ink', 'left', 'left-dark', 'left-ink', 'correct', 'wrong', 'accent-text',
] as const;
export type Colors = Record<(typeof COLORS)[number], string>;

export function readColors(): Colors {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(COLORS.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])) as Colors;
}

export interface Scene {
  song: Song;
  hands: Record<Hand, boolean>;
  noteNames: boolean;
  fullKeyboard: boolean;
  /** Keys the learner holds down on a connected keyboard. */
  held: ReadonlyMap<number, 'right' | 'wrong'>;
  /** With a keyboard connected, the learner's own notes must be as clear as the app's. */
  learning: boolean;
  /** Printed numbers of measures where a scan was corrected. */
  corrected: ReadonlySet<string>;
  colors: Colors;
}

const noteName = (n: Note) => (n.step ? n.step + (ACCIDENTALS[n.alter] ?? '') : SHARP_NAMES[n.midi % 12]);

export function draw(g: CanvasRenderingContext2D, width: number, height: number, scene: Scene, position: number) {
  const { song, hands, noteNames, fullKeyboard, held, learning, corrected, colors } = scene;
  const [low, high] = keyRange(song.notes, width, fullKeyboard);
  const keys = layoutKeys(low, high, width);
  const whiteWidth = keys.get(low)!.width;
  const keyboardHeight = Math.max(64, Math.min(whiteWidth * 5, height * 0.3));
  const floor = height - keyboardHeight;
  const scale = floor / VISIBLE_SEC;
  const y = (sec: number) => floor - (sec - position) * scale;

  g.fillStyle = colors.stage;
  g.fillRect(0, 0, width, height);
  g.fillStyle = colors.lane;
  for (const key of keys.values()) if (key.black) g.fillRect(key.x, 0, key.width, floor);

  g.font = '500 13px system-ui, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  for (const bar of song.bars) {
    const at = y(bar.startSec);
    if (at < 0) break;
    if (at > floor) continue;
    g.fillStyle = colors.line;
    g.fillRect(0, Math.round(at), width, 1);
    const mark = corrected.has(bar.number);
    g.fillStyle = colors[mark ? 'accent-text' : 'faint'];
    g.fillText(mark ? `${bar.number} corrected` : bar.number, 6, at - 5);
  }

  const pressed = new Map<number, Hand>();
  // White-key notes first, so that the narrower black-key notes stay on top.
  for (const black of [false, true]) {
    for (const note of song.notes) {
      if (note.startSec > position + VISIBLE_SEC) break;
      if (note.endSec < position) continue;
      const key = keys.get(note.midi);
      if (!key || key.black !== black) continue;
      const active = hands[note.hand];
      if (active && note.startSec <= position && note.endSec > position) pressed.set(note.midi, note.hand);
      drawNote(g, note, key, y(note.endSec), y(note.startSec), active || learning, noteNames, colors);
    }
  }

  drawKeyboard(g, keys, pressed, held, floor, keyboardHeight, colors);
  g.fillStyle = colors.felt;
  g.fillRect(0, floor - 2, width, 4);
}

function drawNote(
  g: CanvasRenderingContext2D, note: Note, key: Key, top: number, bottom: number,
  active: boolean, showName: boolean, colors: Colors,
) {
  // The small gap keeps repeated notes on one key apart.
  const height = Math.max(4, bottom - top - 2);
  const inset = key.black ? 0 : Math.min(2, key.width * 0.08);
  g.globalAlpha = active ? 1 : 0.22;
  g.fillStyle = colors[key.black ? `${note.hand}-dark` as const : note.hand];
  g.beginPath();
  g.roundRect(key.x + inset, top + 1, key.width - inset * 2, height, Math.min(6, key.width / 4, height / 2));
  g.fill();
  const name = noteName(note);
  const size = Math.min(15, (key.width * 1.25) / Math.max(name.length, 1.4));
  if (showName && size >= 8 && height > size + 4) {
    g.fillStyle = colors[`${note.hand}-ink`];
    g.font = `650 ${size}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText(name, key.x + key.width / 2, top + height - 4);
  }
  g.globalAlpha = 1;
}

/** Marks a key the learner is holding: a tick when it's right, a cross when it isn't. */
function drawPlayed(g: CanvasRenderingContext2D, key: Key, bottom: number, right: boolean, colors: Colors) {
  const r = Math.min(13, key.width * 0.42);
  const x = key.x + key.width / 2;
  const y = bottom - r - 5;
  g.fillStyle = colors[right ? 'correct' : 'wrong'];
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  const s = r * 0.45;
  g.beginPath();
  if (right) {
    g.moveTo(x - s, y);
    g.lineTo(x - s * 0.2, y + s * 0.8);
    g.lineTo(x + s, y - s * 0.8);
  } else {
    g.moveTo(x - s, y - s);
    g.lineTo(x + s, y + s);
    g.moveTo(x + s, y - s);
    g.lineTo(x - s, y + s);
  }
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(1.5, r * 0.22);
  g.stroke();
}

function drawKeyboard(
  g: CanvasRenderingContext2D, keys: Map<number, Key>, pressed: Map<number, Hand>,
  held: Scene['held'],
  top: number, height: number, colors: Colors,
) {
  for (const black of [false, true]) {
    for (const key of keys.values()) {
      if (key.black !== black) continue;
      const hand = pressed.get(key.midi);
      const h = black ? height * 0.62 : height;
      g.fillStyle = hand ? colors[black ? `${hand}-dark` as const : hand] : colors[black ? 'key-black' : 'key-white'];
      g.beginPath();
      g.roundRect(key.x, top, key.width, h, [0, 0, Math.min(5, key.width / 5), Math.min(5, key.width / 5)]);
      g.fill();
      g.strokeStyle = colors['key-edge'];
      g.lineWidth = 1;
      g.stroke();
      const played = held.get(key.midi);
      if (played) drawPlayed(g, key, top + h, played === 'right', colors);
      if (key.midi % 12 === 0 && !played) {
        const size = Math.max(8, Math.min(13, key.width * 0.7));
        g.fillStyle = hand ? colors[`${hand}-ink`] : colors['key-text'];
        g.font = `500 ${size}px system-ui, sans-serif`;
        g.textAlign = 'center';
        g.fillText(`C${key.midi / 12 - 1}`, key.x + key.width / 2, top + height - 7);
      }
    }
  }
}
