import { useState } from 'react';
import type { Issue } from '../score/types';
import { EditMeasure } from './EditMeasure';
import type { Line, Scan } from './lines';
import { fingerprint, midiOf, type Change, type Sound } from './measures';
import { pretty, PrintedMeasure } from './PrintedMeasure';
import { TICKS } from './ticks';
import { useLines, type ScanState } from './useScan';

/** One hand's notes from left to right, with the ones that differ from the other reading outlined. */
function Notes({ title, sounds, other, hand, nominal, range }: {
  title: string; sounds: Sound[]; other: Sound[]; hand: 'right' | 'left'; nominal: number; range: [number, number];
}) {
  const [low, high] = range;
  const row = 13;
  const wide = 300;
  const height = Math.max(3, high - low + 1) * row;
  const same = new Set(fingerprint(other).split('\n'));
  const notes = sounds.flatMap((s) => s.pitches.map((pitch) => ({ ...s, pitch, midi: midiOf(pitch)! })));
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <svg className="roll" viewBox={`0 0 ${wide} ${height}`} role="img"
        aria-label={notes.map((n) => `${pretty(n.pitch)} at beat ${+(n.start / TICKS + 1).toFixed(2)}`).join(', ') || 'No notes'}>
        {Array.from({ length: Math.ceil(nominal / TICKS) - 1 }, (_, i) => (
          <line key={i} x1={((i + 1) * TICKS * wide) / nominal} x2={((i + 1) * TICKS * wide) / nominal} y1="0" y2={height} />
        ))}
        {notes.map((n, i) => {
          const changed = !same.has(fingerprint([{ ...n, pitches: [n.pitch] }]));
          const x = (n.start * wide) / nominal;
          const y = (high - n.midi) * row;
          return (
            <g key={i} className={changed ? `${hand} changed` : hand}>
              <rect x={x + 1} y={y + 1} width={Math.max(3, (n.length * wide) / nominal - 2)} height={row - 2} rx="2" />
              <text x={x + 4} y={y + row - 3.5}>{pretty(n.pitch)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function ChangeCard({ change, scan, lines, decide, onEdit }: {
  change: Change; scan: Scan; lines: Line[]; decide: ScanState['decide']; onEdit: (measure: number) => void;
}) {
  const { replace, status, measure } = change;
  const reading = scan.readings[measure];
  const pitches = replace ? [...replace.before, ...replace.after].flatMap((s) => s.pitches.map((p) => midiOf(p) ?? 60)) : [];
  const range: [number, number] = [Math.min(...pitches), Math.max(...pitches)];
  const twoHands = Object.keys(reading.hands).length > 1;
  return (
    <li>
      <h4>
        Measure {reading.number}{replace && twoHands && `, ${replace.hand} hand`}
        {(status === 'undone' || (status === 'kept' && change.by === 'claude')) && <span>{status === 'kept' ? 'Kept' : 'Undone'}</span>}
      </h4>
      {change.reason && <p>{change.reason}</p>}
      <PrintedMeasure scan={scan} lines={lines} measure={measure} />
      {replace && pitches.length > 0 && (
        <div className="compare">
          <Notes title="Before" sounds={replace.before} other={replace.after} hand={replace.hand} nominal={reading.nominal} range={range} />
          <Notes title={change.by === 'claude' ? 'Claude' : 'You'} sounds={replace.after} other={replace.before} hand={replace.hand} nominal={reading.nominal} range={range} />
        </div>
      )}
      <div className="buttons">
        {status === 'new' && <button onClick={() => decide(change.id, 'kept')}>Keep</button>}
        {status === 'undone'
          ? <button onClick={() => decide(change.id, 'kept')}>Use the correction</button>
          : <button onClick={() => decide(change.id, 'undone')}>Undo</button>}
        <button onClick={() => onEdit(measure)}>Edit</button>
      </div>
    </li>
  );
}

function ClaudeCheck({ state }: { state: ScanState }) {
  const { review, checking, apiKey, remember } = state;
  if (checking) {
    return (
      <section>
        <p role="status">Claude has compared {checking.done} of {checking.of} lines with the page.</p>
        <progress aria-label="Check" value={checking.done} max={checking.of} />
        <button onClick={state.cancel}>Stop</button>
      </section>
    );
  }
  if (!review!.unchecked.length) return <p className="hint">Claude has compared every line with the page. It can still miss a mistake, so trust your ears too.</p>;
  return (
    <form className="claude" onSubmit={(e) => { e.preventDefault(); void state.check(); }}>
      <h3>Check with Claude (optional)</h3>
      <p className="hint">
        A scan often has a few wrong notes that still add up. Claude can compare it with the page and correct them. This needs your own
        API key from <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Anthropic</a>, which costs money
        per use and is separate from a Claude subscription. The pages and the key go from this device straight to Anthropic.
      </p>
      <label className="field">
        Anthropic API key
        <input id="api-key" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={apiKey}
          onChange={(e) => state.setApiKey(e.target.value)} />
      </label>
      <label className="check">
        Remember the key on this device
        <input id="remember-key" type="checkbox" checked={remember} onChange={(e) => state.setRemember(e.target.checked)} />
      </label>
      <button className="main" disabled={!apiKey.trim()}>
        Check {review!.unchecked.length} {review!.unchecked.length === 1 ? 'line' : 'lines'}
      </button>
    </form>
  );
}

export function ReviewScan({ state, issues, tempo, current, listening, onListen, onSave }: {
  state: ScanState; issues: Issue[]; tempo: number;
  /** The measure being played, which is the likeliest one to correct. */
  current: () => number;
  listening: boolean;
  onListen: (measure: number) => void;
  onSave: () => void;
}) {
  const { scan, changes, unsure, unchecked, tempoMark } = state.review!;
  const lines = useLines(scan);
  const measureNamed = (number: string) => scan.readings.findIndex((r) => r.number === number);
  const isScan = scan.pages.length > 0;
  const [editing, setEditing] = useState<number>();
  const fresh = changes.filter((c) => c.status === 'new').length;
  if (editing !== undefined) {
    return <EditMeasure state={state} lines={lines} measure={editing} listening={listening} go={setEditing}
      onListen={() => onListen(editing)} onDone={() => setEditing(undefined)} />;
  }
  const byYou = changes.filter((c) => c.by === 'you');
  const byClaude = changes.filter((c) => c.by === 'claude');
  return (
    <div className="review">
      {scan.unreadPages.length > 0 && (
        <p className="error">No music could be read on page {scan.unreadPages.join(', ')}, so {scan.unreadPages.length > 1 ? 'they are' : 'it is'} left out.</p>
      )}
      <label className="field tempo">
        Speed at 100%, in quarter notes per minute
        <input id="tempo" type="number" inputMode="numeric" min="20" max="400" key={tempo} defaultValue={Math.round(tempo)}
          onBlur={(e) => {
            const value = e.target.valueAsNumber;
            if (value >= 20 && value <= 400) {
              if (value !== Math.round(tempo)) state.setTempo(value);
            } else e.target.value = String(Math.round(tempo));
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </label>
      {isScan && <p className="hint">
        {!tempoMark
          ? 'The scan can\'t read the tempo, so set it here if the page has one.'
          : tempoMark.numberIsPrinted
            ? `Read by Claude from “${tempoMark.marking}”.`
            : `The page says “${tempoMark.marking}” without a number, so this is Claude's suggestion.`}
      </p>}
      <button className="main" onClick={() => setEditing(current())}>Correct notes by hand</button>
      {isScan && <ClaudeCheck state={state} />}
      {state.error && <p className="error" role="alert">{state.error}</p>}

      {byClaude.length > 0 && (
        <section>
          <h3>Corrected by Claude</h3>
          <p className="hint">These are already in the song. Outlined notes are the ones that differ.</p>
          {fresh > 1 && <button onClick={state.keepAll}>Keep all {fresh}</button>}
          <ul className="changes">
            {byClaude.map((c) => <ChangeCard key={c.id} change={c} scan={scan} lines={lines} decide={state.decide} onEdit={setEditing} />)}
          </ul>
        </section>
      )}

      {(unsure.length > 0 || issues.length > 0) && (
        <section>
          <h3>Worth a look</h3>
          <ul className="changes">
            {unsure.map(({ measure, question }, i) => (
              <li key={`${measure}-${question}`}>
                <h4>Measure {scan.readings[measure].number}</h4>
                <p>{question}</p>
                <PrintedMeasure scan={scan} lines={lines} measure={measure} />
                <div className="buttons">
                  <button onClick={() => setEditing(measure)}>Edit</button>
                  <button onClick={() => state.settle(i)}>Dismiss</button>
                </div>
              </li>
            ))}
            {issues.map(({ measure, message }, i) => (
              <li key={i}>
                <h4>Measure {measure}</h4>
                <p>{message}</p>
                <PrintedMeasure scan={scan} lines={lines} measure={measureNamed(measure)} />
                <div className="buttons"><button onClick={() => setEditing(Math.max(0, measureNamed(measure)))}>Edit</button></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {byYou.length > 0 && (
        <section>
          <h3>Corrected by you</h3>
          <ul className="changes">
            {byYou.map((c) => <ChangeCard key={c.id} change={c} scan={scan} lines={lines} decide={state.decide} onEdit={setEditing} />)}
          </ul>
        </section>
      )}
      {isScan && !unchecked.length && !changes.length && !unsure.length && !issues.length && <p>Nothing was found to correct.</p>}
      <button onClick={onSave}>Save the song</button>
      <p className="hint">Your work is gone when you close the app, so save it as a song file (MusicXML). You can open that file here again, on any device, or in a
        notation app such as MuseScore.</p>
    </div>
  );
}
