export type MidiStatus = 'off' | 'unsupported' | 'refused' | 'no-keyboard' | 'connected';

export interface MidiState {
  status: MidiStatus;
  /** Names of the connected keyboards. */
  names: string[];
}

/** Reads a key press or release from a raw MIDI message; anything else gives undefined. */
export function readKey(data: ArrayLike<number>): { midi: number; down: boolean } | undefined {
  const kind = data[0] & 0xf0;
  if (kind !== 0x90 && kind !== 0x80) return undefined;
  // Many keyboards send "pressed with zero force" to mean released.
  return { midi: data[1], down: kind === 0x90 && data[2] > 0 };
}

/** Listens to every MIDI keyboard plugged into, or paired with, the device. */
export class MidiKeyboard {
  private state: MidiState = { status: 'off', names: [] };
  private listeners = new Set<() => void>();

  constructor(private onKey: (midi: number, down: boolean) => void, private onLost: () => void) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private update(state: MidiState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** Asks the browser for access. Keyboards that are plugged in later are picked up too. */
  async connect() {
    if (!navigator.requestMIDIAccess) return this.update({ status: 'unsupported', names: [] });
    try {
      const access = await navigator.requestMIDIAccess();
      access.onstatechange = () => this.listen(access);
      this.listen(access);
    } catch {
      this.update({ status: 'refused', names: [] });
    }
  }

  private listen(access: MIDIAccess) {
    const inputs = [...access.inputs.values()].filter((input) => input.state === 'connected');
    for (const input of inputs) {
      input.onmidimessage = (e) => {
        const key = e.data && readKey(e.data);
        if (key) this.onKey(key.midi, key.down);
      };
    }
    // A keyboard that is unplugged never reports its keys as released.
    if (inputs.length < this.state.names.length) this.onLost();
    this.update({
      status: inputs.length ? 'connected' : 'no-keyboard',
      names: inputs.map((input) => input.name ?? 'MIDI keyboard'),
    });
  }
}
