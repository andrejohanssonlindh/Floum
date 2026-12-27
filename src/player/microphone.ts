import { Ear, FRAME } from './ear';

export type MicStatus = 'off' | 'starting' | 'unsupported' | 'refused' | 'not-found' | 'listening';

const LISTEN_MS = 25;

/** Listens to an acoustic piano, or one without a cable. Sound is analysed here and never stored or sent. */
export class Microphone {
  private status: MicStatus = 'off';
  private listeners = new Set<() => void>();
  private stopListening?: () => void;

  constructor(private wanted: () => Set<number>, private onStrike: (midi: number) => void) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getStatus = () => this.status;

  private update(status: MicStatus) {
    this.status = status;
    for (const listener of this.listeners) listener();
  }

  async start() {
    if (this.status === 'starting' || this.status === 'listening') return;
    if (!navigator.mediaDevices?.getUserMedia) return this.update('unsupported');
    this.update('starting');
    // Made before waiting for permission, because browsers only let a tap start audio.
    const ctx = new AudioContext();
    let stream: MediaStream;
    try {
      // The clean-up meant for speech would remove much of the piano.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await ctx.resume();
    } catch (e) {
      void ctx.close();
      return this.update(e instanceof DOMException && e.name === 'NotFoundError' ? 'not-found' : 'refused');
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = FRAME;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const ear = new Ear(ctx.sampleRate);
    const frame = new Float32Array(FRAME);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(frame);
      for (const midi of ear.hear(frame, this.wanted())) this.onStrike(midi);
    }, LISTEN_MS);

    this.stopListening = () => {
      clearInterval(timer);
      ctx.onstatechange = null;
      for (const track of stream.getTracks()) track.stop();
      void ctx.close();
    };
    // The microphone can be unplugged, or taken over by a phone call.
    for (const track of stream.getTracks()) track.onended = () => this.stop();
    ctx.onstatechange = () => {
      if (ctx.state !== 'running') this.stop();
    };
    this.update('listening');
  }

  stop() {
    this.stopListening?.();
    this.stopListening = undefined;
    this.update('off');
  }
}
