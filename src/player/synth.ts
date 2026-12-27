/** Strength of each harmonic, roughly like a struck string. */
const HARMONICS = [0, 1, 0.55, 0.28, 0.2, 0.09, 0.07, 0.04, 0.02];

export interface Voice {
  /** Lets go of the key at the given audio time. */
  release(at: number): void;
}

/** A small built-in piano-like sound, so nothing has to be downloaded. */
export class Synth {
  private out: GainNode;
  private wave: PeriodicWave;

  constructor(private ctx: AudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    this.out = ctx.createGain();
    this.out.connect(limiter).connect(ctx.destination);
    this.wave = ctx.createPeriodicWave(new Float32Array(HARMONICS.length), new Float32Array(HARMONICS));
  }

  setVolume(volume: number) {
    this.out.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.01);
  }

  press(midi: number, at: number): Voice {
    const { ctx } = this;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.wave);
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);

    // Low strings ring longer than high ones, and high notes sound louder at equal strength.
    const ring = 3.2 * 2 ** ((60 - midi) / 24);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(0.3 * 2 ** ((60 - midi) / 40), at + 0.006);
    envelope.gain.setTargetAtTime(0, at + 0.006, ring / 3);

    // The release has its own gain, so it can be scheduled without disturbing the ringing.
    const damper = ctx.createGain();
    osc.connect(envelope).connect(damper).connect(this.out);
    osc.start(at);
    osc.stop(at + ring * 3);
    osc.onended = () => damper.disconnect();
    return {
      release: (when) => {
        const t = Math.max(when, ctx.currentTime);
        damper.gain.setTargetAtTime(0, t, 0.05);
        osc.stop(Math.max(t, at) + 0.4);
      },
    };
  }
}
