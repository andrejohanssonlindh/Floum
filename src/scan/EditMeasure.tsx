import { useState, type MouseEvent } from 'react';
import type { Hand } from '../score/types';
import type { Line } from './lines';
import { midiOf, pitchOfKey, type MeasureReading, type Sound } from './measures';
import { changeLength, HIGHEST, joinChords, LOWEST, movePitch, moveStart, splitChords, type SingleNote } from './notes';
import { pretty, PrintedMeasure } from './PrintedMeasure';
import { TICKS } from './ticks';
import type { ScanState } from './useScan';

const WIDTH = 340;
const ROW = 17;
const BLACK = new Set([1, 3, 6, 8, 10]);
const STEPS: [string, number][] = [['1', 1], ['1/2', 1 / 2], ['1/3 (triplet)', 1 / 3], ['1/4', 1 / 4], ['1/6', 1 / 6], ['1/8', 1 / 8]];

const endOf = (sounds: Sound[]) => Math.max(0, ...sounds.map((s) => s.start + s.length));

const showNote = (el: SVGGElement | null) => el?.scrollIntoView({ block: 'nearest' });

/** Where the measure should end. A pickup is meant to be short, but nothing is meant to be too long. */
const properEnd = ({ hands, nominal }: MeasureReading) => Math.min(endOf(Object.values(hands).flat()) || nominal, nominal);

/** Correcting one measure by hand: tap to add a note, tap a note to change it. */
export function EditMeasure({ state, lines, measure, listening, go, onListen, onDone }: {
  state: ScanState; lines: Line[]; measure: number; listening: boolean;
  go: (measure: number) => void; onListen: () => void; onDone: () => void;
}) {
  const { scan, changes } = state.review!;
  const reading = scan.readings[measure];
  const removed = changes.find((c) => c.measure === measure && !c.replace && c.status !== 'undone');
  const now = state.handsNow(measure);
  const bothHands = Object.keys(now) as Hand[];
  const [chosenHand, setHand] = useState<Hand>('right');
  const hand = bothHands.includes(chosenHand) ? chosenHand : bothHands[0];
  const [stepSize, setStepSize] = useState(1 / 2);
  const [selected, setSelected] = useState<number>();

  const notes = splitChords(now[hand]!);
  const note = selected === undefined ? undefined : notes[selected];
  // There is room for more in a measure that was read too short, and to mend one that was read too long.
  const room = Math.max(reading.nominal, endOf(Object.values(now).flat()));
  const limits = { end: room, step: Math.round(stepSize * TICKS), key: reading.key };

  const keys = bothHands.flatMap((h) => splitChords(now[h]!)).map((n) => midiOf(n.pitch)!);
  const middle = hand === 'left' ? 48 : 72;
  const low = Math.max(LOWEST, Math.min(...(keys.length ? keys : [middle - 6])) - 4);
  const high = Math.min(HIGHEST, Math.max(...(keys.length ? keys : [middle + 6])) + 4);
  const height = (high - low + 1) * ROW;
  const x = (ticks: number) => (ticks * WIDTH) / room;
  const y = (midi: number) => (high - midi) * ROW;

  const save = (next: SingleNote[], keep?: SingleNote) => {
    const sounds = joinChords(next, Math.max(properEnd(reading), endOf(joinChords(next, 0))));
    state.edit(measure, hand, sounds);
    const at = keep && splitChords(sounds).findIndex((n) => n.pitch === keep.pitch && n.start === keep.start && n.length === keep.length);
    setSelected(at === undefined || at < 0 ? undefined : at);
  };
  const change = (to: SingleNote) => to !== note && save(notes.map((n, i) => (i === selected ? to : n)), to);
  const addAt = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const midi = high - Math.floor(((e.clientY - box.top) / box.height) * (high - low + 1));
    const start = Math.floor((((e.clientX - box.left) / box.width) * room) / limits.step) * limits.step;
    if (start >= room || midi < low || midi > high) return;
    const added: SingleNote = { start, length: Math.min(limits.step, room - start), pitch: pitchOfKey(midi, reading.key), tie: 'none' };
    save([...notes, added], added);
  };
  const turnTo = (to: number) => {
    setSelected(undefined);
    go(to);
  };

  return (
    <div className="edit">
      <div className="turn">
        <button disabled={measure === 0} onClick={() => turnTo(measure - 1)} aria-label="Previous measure">‹</button>
        <h3 aria-live="polite">Measure {reading.number}</h3>
        <button disabled={measure === scan.readings.length - 1} onClick={() => turnTo(measure + 1)} aria-label="Next measure">›</button>
      </div>
      <PrintedMeasure scan={scan} lines={lines} measure={measure} />
      {removed ? (
        <>
          <p>This measure is removed from the song.</p>
          <button onClick={() => state.decide(removed.id, 'undone')}>Put it back</button>
        </>
      ) : (
        <>
          {bothHands.length > 1 && (
            <div className="hands" role="group" aria-label="Hand to correct">
              {(['left', 'right'] as const).map((h) => (
                <button key={h} className={`hand ${h}`} aria-pressed={h === hand} onClick={() => { setHand(h); setSelected(undefined); }}>
                  {h === 'left' ? 'Left' : 'Right'}
                </button>
              ))}
            </div>
          )}
          <p className="hint">Tap an empty place to add a note, or a note to change it.</p>
          <div className="editor">
            <svg className="roll" viewBox={`0 0 ${WIDTH} ${height}`} onClick={addAt} role="group" aria-label={`Notes for the ${hand} hand`}>
              {Array.from({ length: high - low + 1 }, (_, i) => low + i).map((midi) => (
                <g key={midi} className="row">
                  {BLACK.has(midi % 12) && <rect className="black" y={y(midi)} width={WIDTH} height={ROW} />}
                  {midi % 12 === 0 && <line x2={WIDTH} y1={y(midi) + ROW} y2={y(midi) + ROW} />}
                </g>
              ))}
              {Array.from({ length: Math.ceil(room / limits.step) - 1 }, (_, i) => (i + 1) * limits.step).map((at) => (
                <line key={at} className={at % TICKS ? 'fine' : undefined} x1={x(at)} x2={x(at)} y2={height} />
              ))}
              {bothHands.filter((h) => h !== hand).flatMap((h) => splitChords(now[h]!).map((n, i) => (
                <g key={`${h}${i}`} className={`${h} other`}>
                  <rect x={x(n.start) + 1} y={y(midiOf(n.pitch)!) + 1} width={Math.max(3, x(n.length) - 2)} height={ROW - 2} rx="2" />
                </g>
              )))}
              {notes.map((n, i) => {
                const pick = () => setSelected(i === selected ? undefined : i);
                return (
                  <g key={i} ref={i === selected ? showNote : undefined} className={i === selected ? `${hand} changed` : hand} role="button" tabIndex={0} aria-pressed={i === selected}
                    aria-label={`${pretty(n.pitch)} at beat ${+(n.start / TICKS + 1).toFixed(2)}`}
                    onClick={(e) => { e.stopPropagation(); pick(); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}>
                    <rect x={x(n.start) + 1} y={y(midiOf(n.pitch)!) + 1} width={Math.max(3, x(n.length) - 2)} height={ROW - 2} rx="2" />
                    <text x={x(n.start) + 5} y={y(midiOf(n.pitch)!) + ROW - 5}>{pretty(n.pitch)}</text>
                  </g>
                );
              })}
            </svg>
          </div>
          <label className="field tempo">
            Smallest step, in beats
            <select id="edit-step" value={stepSize} onChange={(e) => setStepSize(Number(e.target.value))}>
              {STEPS.map(([name, size]) => <option key={name} value={size}>{name}</option>)}
            </select>
          </label>
          <div className="tools" role="group" aria-label="Change the chosen note">
            <button disabled={!note} onClick={() => change(movePitch(note!, 1, reading.key))}>Higher</button>
            <button disabled={!note} onClick={() => change(movePitch(note!, 12, reading.key))}>Octave up</button>
            <button disabled={!note} onClick={() => change(moveStart(note!, -1, limits))}>Earlier</button>
            <button disabled={!note} onClick={() => change(changeLength(note!, 1, limits))}>Longer</button>
            <button disabled={!note} onClick={() => change(movePitch(note!, -1, reading.key))}>Lower</button>
            <button disabled={!note} onClick={() => change(movePitch(note!, -12, reading.key))}>Octave down</button>
            <button disabled={!note} onClick={() => change(moveStart(note!, 1, limits))}>Later</button>
            <button disabled={!note} onClick={() => change(changeLength(note!, -1, limits))}>Shorter</button>
          </div>
          <div className="buttons">
            <button disabled={!note} onClick={() => save(notes.filter((_, i) => i !== selected))}>Delete note</button>
            <button disabled={!state.canStepBack} onClick={() => { setSelected(undefined); state.stepBack(); }}>Undo</button>
            <button onClick={onListen}>{listening ? 'Stop' : 'Listen'}</button>
          </div>
          {scan.readings.length > 1 && <button className="quiet" onClick={() => state.removeMeasure(measure)}>Remove this whole measure</button>}
        </>
      )}
      <button className="main" onClick={onDone}>Done</button>
    </div>
  );
}
