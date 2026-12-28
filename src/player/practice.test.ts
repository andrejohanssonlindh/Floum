import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { examples } from '../examples';
import { parseMusicXml } from '../score/musicxml';
import { readKey } from './midi';
import { Player } from './player';
import { Practice } from './practice';

/** An audio system that makes no sound and whose clock the test moves by hand. */
class FakeAudio {
  static clock = 0;
  state = 'running';
  destination = {};
  get currentTime() {
    return FakeAudio.clock;
  }
  resume = async () => {};
  private node = (): unknown => {
    const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} };
    return {
      gain: param, frequency: param, setPeriodicWave() {}, start() {}, stop() {}, disconnect() {},
      connect: (to: unknown) => to,
    };
  };
  createGain = this.node;
  createOscillator = this.node;
  createDynamicsCompressor = this.node;
  createPeriodicWave = () => ({});
}

const pass = (seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.025) {
    FakeAudio.clock += 0.025;
    vi.advanceTimersByTime(25);
  }
};

let player: Player;
let practice: Practice;
const beat = 60 / 108; // Ode to Joy: E E F G in the right hand, C and G held in the left.

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudio);
  player = new Player();
  practice = new Practice(player);
  player.load(parseMusicXml(examples[0].xml));
  player.setHand('right', false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits at each note until the right key is pressed', async () => {
  practice.setWait(true);
  await player.play();
  pass(5);
  expect(player.now()).toBeCloseTo(0);

  practice.press(62);
  expect(practice.held.get(62)).toBe('wrong');
  pass(1);
  expect(player.now()).toBeCloseTo(0);

  practice.press(64);
  expect(practice.held.get(64)).toBe('right');
  pass(3);
  expect(player.now()).toBeCloseTo(beat);
});

it('wants every note of both hands when the app plays both', async () => {
  player.setHand('right', true);
  practice.setWait(true);
  await player.play();
  pass(3);
  practice.press(64);
  practice.press(48);
  pass(1);
  expect(player.now()).toBeCloseTo(0);
  practice.press(55);
  pass(3);
  expect(player.now()).toBeCloseTo(beat);
});

it('moves on by ear when most of a big chord was heard', async () => {
  player.setHand('right', true);
  practice.setWait(true);
  await player.play();
  pass(3);
  expect([...practice.wanted()].sort()).toEqual([48, 55, 64]);
  practice.press(64, true);
  expect([...practice.wanted()].sort()).toEqual([48, 55]);
  practice.press(48, true);
  pass(3);
  expect(player.now()).toBeCloseTo(beat);
});

it('flows on without a stop when a note is played slightly early, but not far too early', async () => {
  practice.setWait(true);
  await player.play();
  pass(1);
  practice.press(64);
  expect(practice.held.get(64)).toBe('wrong');
  pass(0.8);
  practice.press(64);
  expect(practice.held.get(64)).toBe('right');
  pass(0.4);
  expect(player.now()).toBeCloseTo(0.2);
});

it('starts over from the new place after a jump', async () => {
  practice.setWait(true);
  await player.play();
  player.seek(beat * 1.5);
  pass(3);
  expect(player.now()).toBeCloseTo(beat * 2);
  practice.press(65);
  pass(3);
  expect(player.now()).toBeCloseTo(beat * 3);
});

it('only judges the notes when waiting is off', async () => {
  await player.play();
  pass(2.1);
  practice.press(64);
  practice.press(66);
  expect([...practice.held.values()]).toEqual(['right', 'wrong']);
  pass(3);
  expect(player.now()).toBeCloseTo(3.1);
});

it('reads key presses from MIDI messages', () => {
  expect(readKey([0x93, 60, 80])).toEqual({ midi: 60, down: true });
  expect(readKey([0x90, 60, 0])).toEqual({ midi: 60, down: false });
  expect(readKey([0x80, 60, 40])).toEqual({ midi: 60, down: false });
  expect(readKey([0xb0, 64, 127])).toBeUndefined();
});
