import type { Hand, Note } from '../score/types';
import type { Player } from './player';

/** Notes written this close together, in seconds, count as one chord. */
const CHORD_SEC = 0.04;
/** How far from its written time a note may be played and still count, in real seconds. */
const TOLERANCE_SEC = 0.3;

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

  press(midi: number) {
    this.held.set(midi, this.judge(midi) ? 'right' : 'wrong');
  }

  release(midi: number) {
    this.held.delete(midi);
  }

  releaseAll() {
    this.held.clear();
  }

  private judge(midi: number): boolean {
    const now = this.player.now();
    const reach = TOLERANCE_SEC * this.player.state.speed;
    if (!this.wait) return this.steps.some((s) => Math.abs(s.time - now) <= reach && s.keys.has(midi));

    const step = this.steps[this.next];
    // Pressing far too early doesn't count, or the music could be rushed through in silence.
    if (!step || step.time - now > reach || !step.keys.has(midi)) return false;
    this.done.add(midi);
    if (this.done.size === step.keys.size) {
      this.next++;
      this.done.clear();
      this.updateLimit();
    }
    return true;
  }
}
