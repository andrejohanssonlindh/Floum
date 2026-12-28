import type { Hand, Song } from '../score/types';
import { Synth, type Voice } from './synth';

/** Silence before the first note, so there is time to see it coming. */
export const LEAD_IN = 2;
const TICK_MS = 25;
/** Sound is handed to the audio system this far ahead, so a busy screen can't make it stutter. */
const LOOKAHEAD = 0.12;

export interface PlayerState {
  playing: boolean;
  speed: number;
  hands: Record<Hand, boolean>;
  sound: boolean;
}

/**
 * Keeps time for a song and plays it. Positions are in seconds at the score's own tempo;
 * `speed` scales how fast they pass. The audio clock drives everything, so sound and picture agree.
 */
export class Player {
  state: PlayerState = { playing: false, speed: 1, hands: { right: true, left: true }, sound: true };
  private song?: Song;
  private ctx?: AudioContext;
  private synth?: Synth;
  private position = -LEAD_IN;
  private anchor = 0;
  /** The music holds here until the limit moves. */
  private limit = Infinity;
  /** Playing ends here. */
  private end = Infinity;
  /** Called when the position jumps, or the song or hands change. */
  onMove?: () => void;
  private nextNote = 0;
  private voices: { end: number; hand: Hand; voice: Voice }[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private starting = false;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private update(change: Partial<PlayerState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  load(song: Song) {
    this.pause();
    this.song = song;
    this.seek(-LEAD_IN);
  }

  get notes() {
    return this.song?.notes ?? [];
  }

  /** Where the music is now. */
  now(): number {
    if (!this.state.playing || !this.ctx) return this.position;
    return Math.min(this.position + (this.ctx.currentTime - this.anchor) * this.state.speed, this.limit);
  }

  /** Holds the music at a position; undefined lets it run on. */
  setLimit(position = Infinity) {
    this.position = this.now();
    this.anchor = this.ctx?.currentTime ?? 0;
    this.limit = position;
    if (this.state.playing) this.tick();
  }

  /** Where the picture should be: held back to match when the speaker is actually heard. */
  heard(): number {
    const now = this.now();
    if (!this.state.playing || now >= this.limit) return now;
    return now - (this.ctx?.outputLatency || 0) * this.state.speed;
  }

  /** Plays on from here, to the end of the song or until a position. */
  async play(until = Infinity) {
    if (this.state.playing || this.starting || !this.song) return;
    this.end = until;
    this.starting = true;
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        this.ctx = ctx;
        this.synth = new Synth(ctx);
        // A phone call or another app can take the sound away; stop rather than freeze.
        ctx.onstatechange = () => {
          if (ctx.state !== 'running') this.pause();
        };
      }
      await this.ctx.resume();
    } finally {
      this.starting = false;
    }
    this.synth!.setVolume(this.state.sound ? 1 : 0);
    if (this.position >= this.song.durationSec) this.seek(-LEAD_IN);
    this.anchor = this.ctx.currentTime;
    this.update({ playing: true });
    this.timer = setInterval(this.tick, TICK_MS);
    this.tick();
  }

  pause() {
    if (!this.state.playing) return;
    this.position = this.now();
    clearInterval(this.timer);
    this.silence();
    this.update({ playing: false });
    this.findNextNote();
  }

  toggle() {
    if (this.state.playing) this.pause();
    else void this.play();
  }

  seek(position: number) {
    if (!this.song) return;
    this.silence();
    this.position = Math.min(Math.max(position, -LEAD_IN), this.song.durationSec);
    this.anchor = this.ctx?.currentTime ?? 0;
    this.limit = Infinity;
    this.findNextNote();
    this.onMove?.();
  }

  setSpeed(speed: number) {
    this.position = this.now();
    this.anchor = this.ctx?.currentTime ?? 0;
    this.update({ speed });
  }

  setHand(hand: Hand, on: boolean) {
    if (!on) this.silence(hand);
    this.update({ hands: { ...this.state.hands, [hand]: on } });
    this.onMove?.();
  }

  setSound(sound: boolean) {
    this.synth?.setVolume(sound ? 1 : 0);
    this.update({ sound });
  }

  private findNextNote() {
    const index = this.song?.notes.findIndex((n) => n.startSec >= this.position - 0.001) ?? -1;
    this.nextNote = index < 0 ? (this.song?.notes.length ?? 0) : index;
  }

  private silence(hand?: Hand) {
    this.voices = this.voices.filter((v) => {
      if (hand && v.hand !== hand) return true;
      v.voice.release(0);
      return false;
    });
  }

  private tick = () => {
    const { song, ctx, synth } = this;
    if (!song || !ctx || !synth) return;
    const { speed, hands } = this.state;
    const now = this.now();
    if (now >= Math.min(song.durationSec, this.end)) {
      this.pause();
      return;
    }
    const horizon = now + LOOKAHEAD * speed;
    const audioTime = (position: number) => this.anchor + (position - this.position) / speed;

    this.voices = this.voices.filter((v) => {
      if (v.end > horizon) return true;
      v.voice.release(audioTime(v.end));
      return false;
    });
    for (; this.nextNote < song.notes.length; this.nextNote++) {
      const note = song.notes[this.nextNote];
      if (note.startSec > horizon || note.startSec >= Math.min(this.limit, this.end - 0.001)) break;
      if (!hands[note.hand]) continue;
      const voice = synth.press(note.midi, Math.max(audioTime(note.startSec), ctx.currentTime));
      this.voices.push({ end: note.endSec, hand: note.hand, voice });
    }
  };
}
