import type { Hand, Note } from '../score/types';
import type { Player } from './player';

/** Notes written this close together, in seconds, count as one chord. */
const CHORD_SEC = 0.04;
/** How far from its written time a note may be played and still count, in real seconds. */
const TOLERANCE_SEC = 0.3;
/** Share of a larger chord that is enough by ear, where notes can hide behind each other. */
const ENOUGH_BY_EAR = 0.6;

export interface Step {
  time: number;
  keys: Set<number>;
}

/** Groups notes into the chords and single notes to be played one after another. */
export function stepsFor(notes: Note[], hands: Record<Hand, boolean>): Step[] {
  const steps: Step[] = [];
  for (const note of notes) {
    if (!hands[note.hand]) continue;
    const last = steps.at(-1);
    if (last && note.startSec - last.time < CHORD_SEC) last.keys.add(note.midi);
    else steps.push({ time: note.startSec, keys: new Set([note.midi]) });
  }
  return steps;
}

/**
 * Follows what the learner plays. The learner plays the hands the app has switched off,
 * or both when the app plays both. In wait mode the music stops at each step until it's played.
 */
export class Practice {
  /** Keys held down now, and whether each was a right one. */
  readonly held = new Map<number, 'right' | 'wrong'>();
  private steps: Step[] = [];
  private next = 0;
  private done = new Set<number>();
  private wait = false;

  constructor(private player: Player) {
    player.onMove = () => this.reset();
  }

  learnerHands(): Record<Hand, boolean> {
    const { right, left } = this.player.state.hands;
    return right && left ? { right, left } : { right: !right, left: !left };
  }

  setWait(wait: boolean) {
    this.wait = wait;
    this.reset();
  }

  /** Starts over from where the music is: after a jump, a new song or a change of hands. */
  private reset() {
    const now = this.player.now();
    this.steps = stepsFor(this.player.notes, this.learnerHands());
    this.next = this.steps.findIndex((s) => s.time >= now - 0.001);
    if (this.next < 0) this.next = this.steps.length;
    this.done.clear();
    this.updateLimit();
  }

  private updateLimit() {
    this.player.setLimit(this.wait ? this.steps[this.next]?.time : undefined);
  }

  /** `byEar` is for keys heard by the microphone, which can't pick out every note of a big chord. */
  press(midi: number, byEar = false) {
    this.held.set(midi, this.judge(midi, byEar) ? 'right' : 'wrong');
  }

  release(midi: number) {
    this.held.delete(midi);
  }

  releaseAll() {
    this.held.clear();
  }

  /** The keys that would count as right at this moment. */
  wanted(): Set<number> {
    if (!this.player.state.playing) return new Set();
    const now = this.player.now();
    const reach = TOLERANCE_SEC * this.player.state.speed;
    if (!this.wait) {
      return new Set(this.steps.filter((s) => Math.abs(s.time - now) <= reach).flatMap((s) => [...s.keys]));
    }
    const step = this.steps[this.next];
    if (!step || step.time - now > reach) return new Set();
    return new Set([...step.keys].filter((midi) => !this.done.has(midi)));
  }

  private judge(midi: number, byEar: boolean): boolean {
    // Pressing far too early doesn't count, or the music could be rushed through in silence.
    if (!this.wanted().has(midi)) return false;
    if (!this.wait) return true;
    this.done.add(midi);
    const { size } = this.steps[this.next].keys;
    if (this.done.size >= (byEar && size > 2 ? Math.ceil(size * ENOUGH_BY_EAR) : size)) {
      this.next++;
      this.done.clear();
      this.updateLimit();
    }
    return true;
  }
}
