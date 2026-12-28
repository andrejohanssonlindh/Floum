/**
 * Hears whether given piano keys were struck, from microphone sound.
 *
 * The score says which keys to expect, so this only has to confirm them. That is quicker and
 * surer than writing down every note heard, and lets the music move on within a moment.
 */

export const FRAME = 8192;
/** How many past frames a note is compared with to tell a new strike from one still ringing. */
const MEMORY = 10;

const LOWEST_USABLE_HZ = 180;
const HIGHEST_USABLE_HZ = 5000;
const HARMONICS_CHECKED = 6;

// These were set by trial on recorded piano notes; see the README.
/** Share of a tone that must be new for it to count as struck. */
const NEW_SHARE = 0.35;
/** Tones weaker than this, next to the loudest new one, are ignored. */
const FAINT = 0.02;
/** Share of a key's harmonics that must be heard. */
const ENOUGH = 0.65;
/** How strong a key must be next to the loudest new tone. */
const PROMINENT = 0.12;
/** How strong the tones in between must be to point to a lower key. */
const LOWER_KEY = 0.05;
/** How strong the odd harmonics must be next to the even ones. */
const ODD_SHARE = 0.3;
/** A strike must be heard this many times in a row, because the first thump of a key sounds like many notes. */
const CONFIRM = 2;

export const pitchOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

const COS = Float32Array.from({ length: FRAME / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FRAME));
const SIN = Float32Array.from({ length: FRAME / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FRAME));

/** In-place radix-2 fast Fourier transform of FRAME values. */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const wr = COS[k * (n / size)];
      const wi = SIN[k * (n / size)];
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

const WINDOW = Float32Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));

interface Peak {
  hz: number;
  size: number;
}

/** The clear tones in one frame of sound, lowest first. */
export function findPeaks(frame: Float32Array, sampleRate: number): Peak[] {
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) re[i] = frame[i] * WINDOW[i];
  fft(re, im);
  const hzPerBin = sampleRate / FRAME;
  const last = Math.min(FRAME / 2 - 2, Math.ceil(HIGHEST_USABLE_HZ / hzPerBin) + 1);
  const size = new Float32Array(last + 2);
  let loudest = 0;
  for (let i = 1; i < size.length; i++) {
    size[i] = (Math.hypot(re[i], im[i]) * 4) / FRAME;
    loudest = Math.max(loudest, size[i]);
  }
  const typical = [...size].sort((a, b) => a - b)[size.length >> 1];
  const floor = Math.max(loudest * 0.004, typical * 4, 1e-4);

  const peaks: Peak[] = [];
  for (let i = 2; i <= last; i++) {
    if (size[i] < floor || size[i] < size[i - 1] || size[i] <= size[i + 1]) continue;
    // The true pitch lies between bins; the neighbours' levels show where.
    const [a, b, c] = [size[i - 1], size[i], size[i + 1]].map((v) => Math.log(v + 1e-12));
    peaks.push({ hz: (i + (a - c) / (2 * (a - 2 * b + c))) * hzPerBin, size: size[i] });
  }
  return peaks;
}

/** Strength of the tone nearest to a frequency, or 0 when there is none within reach. */
function toneAt(peaks: Peak[], hz: number, hzPerBin: number): number {
  let best = 0;
  for (const p of peaks) {
    if (p.hz > hz * 1.03) break;
    if (Math.abs(cents(p.hz, hz)) < 35 || Math.abs(p.hz - hz) < hzPerBin * 0.5) best = Math.max(best, p.size);
  }
  return best;
}

export class Ear {
  private streaks = new Map<number, number>();
  /** Keys already reported, until their strike has faded: one press must not count twice. */
  private reported = new Set<number>();
  private history: { peaks: Peak[]; wanted: number[] }[] = [];

  constructor(private sampleRate: number) {}

  /**
   * Takes the latest FRAME samples and returns which of the wanted keys were just struck.
   * Call it regularly, about 40 times a second.
   */
  hear(frame: Float32Array, wanted: Iterable<number>): number[] {
    const peaks = findPeaks(frame, this.sampleRate);
    const keys = [...wanted];
    let struck: number[] = [];
    if (keys.length && this.history.length >= 3) {
      const fresh = this.freshTones(peaks);
      const expected = new Set([...keys, ...this.history.flatMap((h) => h.wanted)]);
      const heard = [...new Set([...keys, ...this.reported])].filter((midi) => this.isStruck(midi, fresh, expected));
      this.streaks = new Map(heard.map((midi) => [midi, (this.streaks.get(midi) ?? 0) + 1]));
      this.reported = new Set([...this.reported].filter((midi) => heard.includes(midi)));
      struck = heard.filter((midi) => this.streaks.get(midi)! >= CONFIRM && !this.reported.has(midi));
      for (const midi of struck) this.reported.add(midi);
    }
    this.history.push({ peaks, wanted: keys });
    if (this.history.length > MEMORY) this.history.shift();
    return struck;
  }

  /** What has been added to the sound in the last moments, leaving out keys that are still ringing. */
  private freshTones(peaks: Peak[]): Peak[] {
    const hzPerBin = this.sampleRate / FRAME;
    const fresh: Peak[] = [];
    for (const { hz, size } of peaks) {
      const before = Math.min(...this.history.map((h) => toneAt(h.peaks, hz, hzPerBin)));
      if (size - before > size * NEW_SHARE) fresh.push({ hz, size: size - before });
    }
    const loudest = Math.max(0, ...fresh.map((p) => p.size));
    return fresh.filter((p) => p.size > loudest * FAINT);
  }

  private isStruck(midi: number, fresh: Peak[], expected: Set<number>): boolean {
    const hzPerBin = this.sampleRate / FRAME;
    const base = pitchOf(midi);
    const tones: { n: number; size: number }[] = [];
    for (let n = 1; tones.length < HARMONICS_CHECKED && base * n < HIGHEST_USABLE_HZ; n++) {
      // Stiff strings sound slightly sharp higher up.
      const hz = base * n * Math.sqrt(1 + 0.0004 * n * n);
      // Small microphones barely pick up the lowest tones.
      if (hz >= LOWEST_USABLE_HZ) tones.push({ n, size: toneAt(fresh, hz, hzPerBin) });
    }
    // Lower harmonics say more about which key it is.
    const weigh = (list: typeof tones) => list.reduce((sum, t) => sum + 1 / Math.sqrt(t.n), 0);
    if (weigh(tones.filter((t) => t.size > 0)) < weigh(tones) * ENOUGH) return false;
    // The key an octave up has only the even harmonics.
    const strongest = (list: typeof tones) => Math.max(0, ...list.map((t) => t.size));
    const odd = strongest(tones.filter((t) => t.n % 2 === 1));
    const even = strongest(tones.filter((t) => t.n % 2 === 0));
    if (odd < even * ODD_SHARE) return false;

    const own = Math.max(...tones.slice(0, 2).map((t) => t.size));
    const loudest = Math.max(...fresh.map((p) => p.size));
    if (own < loudest * PROMINENT) return false;
    return !this.isLowerKey(base, own, fresh, expected);
  }

  /** Whether the tones really belong to a lower key, whose harmonics include this one's. */
  private isLowerKey(base: number, own: number, fresh: Peak[], expected: Set<number>): boolean {
    const hzPerBin = this.sampleRate / FRAME;
    const explained = (hz: number) =>
      [...expected].some((midi) => {
        const n = Math.round(hz / pitchOf(midi));
        return n >= 1 && n <= 10 && Math.abs(cents(hz, n * pitchOf(midi))) < 40;
      });
    return [2, 3].some((divisor) => {
      const between = [1, 2, 3, 4, 5]
        .filter((n) => n % divisor !== 0)
        .map((n) => (base / divisor) * n)
        .filter((hz) => hz > LOWEST_USABLE_HZ && !explained(hz));
      const heard = between.filter((hz) => toneAt(fresh, hz, hzPerBin) > own * LOWER_KEY);
      return between.length > 0 && heard.length >= Math.max(1, between.length * 0.6);
    });
  }
}
