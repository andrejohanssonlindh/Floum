import { useEffect, useMemo, useState, useSyncExternalStore, type DragEvent } from 'react';
import { examples } from './examples';
import { Microphone, type MicStatus } from './player/microphone';
import { MidiKeyboard, type MidiStatus } from './player/midi';
import { Player } from './player/player';
import { Practice } from './player/practice';
import { scoreText } from './score/file';
import { parseMusicXml, ScoreError } from './score/musicxml';
import { ReviewScan } from './scan/ReviewScan';
import { ScanPages } from './scan/ScanPages';
import { useScan } from './scan/useScan';
import type { Song } from './score/types';
import { Dialog } from './ui/Dialog';
import { useSettings, useWakeLock, type Theme } from './ui/settings';
import { Stage } from './ui/Stage';
import { Transport } from './ui/Transport';

const player = new Player();
const practice = new Practice(player);
const keyboard = new MidiKeyboard(
  (midi, down) => (down ? practice.press(midi) : practice.release(midi)),
  () => practice.releaseAll(),
);
/** The microphone hears a key being struck but not let go, so its mark is shown for this long. */
const MARK_MS = 400;
const microphone = new Microphone(
  () => practice.wanted(),
  (midi) => {
    practice.press(midi, true);
    setTimeout(() => practice.release(midi), MARK_MS);
  },
);
const firstSong = parseMusicXml(examples[0].xml);
player.load(firstSong);

const MIDI_HELP: Record<MidiStatus, string> = {
  off: 'Plug in a digital piano with USB, or pair it with Bluetooth, to see whether you hit the right notes.',
  unsupported: "This browser can't use MIDI keyboards. Chrome, Edge and Firefox can on a computer, and Chrome can on Android. No browser on iPhone or iPad can.",
  refused: "The browser didn't allow access to MIDI keyboards. Allow it in the site settings, then try again. If Floum is shown inside another page, open it on its own instead.",
  'no-keyboard': "No keyboard found yet. Turn it on and plug it in, and it will connect by itself.",
  connected: '',
};

const MIC_HELP: Record<MicStatus, string> = {
  off: 'Works with any piano, but less exactly than a cable: it can miss a wrong note inside a chord. The sound stays on this device.',
  starting: 'Waiting for permission to use the microphone.',
  unsupported: "This browser can't use the microphone here.",
  refused: 'The microphone was not allowed. Allow it in the site settings, then try again.',
  'not-found': 'No microphone was found.',
  listening: "Listening. The app's own sound is off so that only your piano is heard. With headphones you can turn it back on.",
};

export function App() {
  const [score, setScore] = useState<{ xml: string; song: Song; scanned?: boolean }>({ xml: examples[0].xml, song: firstSong });
  const [panel, setPanel] = useState<'songs' | 'scan' | 'review' | 'settings' | 'issues'>();
  const [error, setError] = useState('');
  const [settings, changeSettings] = useSettings();
  const { playing, sound, hands } = useSyncExternalStore(player.subscribe, player.getState);
  const { song } = score;
  const midi = useSyncExternalStore(keyboard.subscribe, keyboard.getState);
  const mic = useSyncExternalStore(microphone.subscribe, microphone.getStatus);
  const listening = mic === 'listening';
  const connected = midi.status === 'connected';
  const learning = connected || listening;
  useWakeLock(playing);
  useEffect(() => practice.setWait(learning && settings.wait), [learning, settings.wait]);

  const show = (xml: string, options?: Parameters<typeof parseMusicXml>[1]) => {
    const next = parseMusicXml(xml, options);
    player.load(next);
    setScore({ xml, song: next });
    setError('');
  };

  const scan = useScan((xml, isNew) => {
    // A correction or a new tempo keeps the learner's place in the song.
    const place = isNew ? undefined : player.now() / song.durationSec;
    const next = parseMusicXml(xml, { fallbackTitle: 'Scanned music', parts: isNew ? undefined : song.selectedParts });
    player.load(next);
    if (place !== undefined && place > 0) player.seek(place * next.durationSec);
    setScore({ xml, song: next, scanned: true });
    setError('');
  });
  const corrected = useMemo(() => {
    const measures = score.scanned ? scan.review?.changes.filter((c) => c.replace && c.status !== 'undone') : undefined;
    return new Set(measures?.map((c) => scan.review!.scan.readings[c.measure].number));
  }, [score.scanned, scan.review]);
  const toCheck = song.issues.length +
    (score.scanned && scan.review ? scan.review.unsure.length + scan.review.changes.filter((c) => c.status === 'new').length : 0);

  const saveScore = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([score.xml], { type: 'application/vnd.recordare.musicxml+xml' }));
    link.download = `${song.title.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Scanned music'}.musicxml`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const xml = scoreText(new Uint8Array(await file.arrayBuffer()));
      show(xml, { fallbackTitle: file.name.replace(/\.[^.]+$/, '') });
      setPanel(undefined);
    } catch (e) {
      if (!(e instanceof ScoreError)) console.error(e);
      setError(`${file.name}: ${e instanceof ScoreError ? e.message : 'This file could not be opened.'}`);
      setPanel('songs');
    }
  };

  // The app's own sound would reach the microphone and be taken for the learner's.
  useEffect(() => {
    if (!listening) return;
    player.setSound(false);
    return () => player.setSound(true);
  }, [listening]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (panel || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (e.key === ' ' && target.tagName !== 'BUTTON') {
        e.preventDefault();
        player.toggle();
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && target.tagName !== 'INPUT') {
        // Going back allows a moment's grace, so that pressing twice reaches the bar before.
        const now = player.now();
        const bars = song.bars.map((b) => b.startSec);
        const to = e.key === 'ArrowRight' ? bars.find((t) => t > now + 0.05) : bars.findLast((t) => t < now - 0.4);
        player.seek(to ?? (e.key === 'ArrowRight' ? song.durationSec : -Infinity));
      }
    };
    const onHide = () => document.hidden && player.pause();
    addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [panel, song]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    void openFile(e.dataTransfer.files[0]);
  };
  const togglePart = (id: string) => {
    const on = song.selectedParts.includes(id);
    const parts = song.parts.map((p) => p.id).filter((p) => (p === id ? !on : song.selectedParts.includes(p)));
    if (!parts.length) return;
    try {
      show(score.xml, { parts, fallbackTitle: song.title });
    } catch (e) {
      setError(e instanceof ScoreError ? e.message : 'That part could not be shown.');
    }
  };

  return (
    <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header className="top">
        <div className="title">
          <h1>{song.title}</h1>
          <p>{song.composer}</p>
        </div>
        {score.scanned ? (
          <button className={toCheck ? 'warn' : undefined} onClick={() => setPanel('review')}>
            {toCheck ? `${toCheck} to check` : 'Scan'}
          </button>
        ) : song.issues.length > 0 && (
          <button className="warn" onClick={() => setPanel('issues')}>
            {song.issues.length} to check
          </button>
        )}
        {listening && <span className="listening">Listening</span>}
        <button onClick={() => setPanel('songs')}>Songs</button>
        <button onClick={() => setPanel('settings')}>Settings</button>
      </header>

      <Stage player={player} song={song} hands={hands}
        noteNames={settings.noteNames} fullKeyboard={settings.fullKeyboard}
        held={practice.held} learning={learning} corrected={corrected} />
      <Transport player={player} song={song} />

      {panel === 'songs' && (
        <Dialog title="Songs" onClose={() => { setPanel(undefined); setError(''); }}>
          <button className="main" onClick={() => { setPanel('scan'); setError(''); }}>Scan sheet music</button>
          <label className="file more">
            Open a MusicXML file
            <input id="score-file" type="file" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <p className="hint">Files ending in .musicxml, .mxl or .xml, from MuseScore and most notation apps. These files stay on this device.</p>
          {scan.review && !score.scanned && (
            <button onClick={() => { scan.reopen(); setPanel(undefined); }}>Back to your scan</button>
          )}
          <h3>Examples</h3>
          <ul className="songs">
            {examples.map((s) => (
              <li key={s.title}>
                <button onClick={() => { show(s.xml); setPanel(undefined); }}>
                  <b>{s.title}</b> <span>{s.by}</span> <span>{s.level}</span>
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}

      {panel === 'scan' && (
        <Dialog title="Scan sheet music" onClose={() => { scan.cancelRead(); setPanel((p) => (p === 'scan' ? undefined : p)); }}>
          <ScanPages scan={scan} onDone={() => setPanel('review')} />
        </Dialog>
      )}

      {panel === 'review' && score.scanned && scan.review && (
        <Dialog title="Your scan" onClose={() => setPanel(undefined)}>
          <ReviewScan state={scan} issues={song.issues} tempo={song.tempo} onSave={saveScore} />
        </Dialog>
      )}

      {panel === 'settings' && (
        <Dialog title="Settings" onClose={() => setPanel(undefined)}>
          <fieldset>
            <legend>Appearance</legend>
            <div className="choices">
              {(['system', 'light', 'dark'] as Theme[]).map((theme) => (
                <label key={theme}>
                  <input id={`theme-${theme}`} type="radio" name="theme" checked={settings.theme === theme}
                    onChange={() => changeSettings({ theme })} />
                  {{ system: 'Same as device', light: 'Light', dark: 'Dark' }[theme]}
                </label>
              ))}
            </div>
          </fieldset>
          <Check id="note-names" label="Show note names" checked={settings.noteNames} onChange={(noteNames) => changeSettings({ noteNames })} />
          <Check id="full-keyboard" label="Show all 88 keys" checked={settings.fullKeyboard} onChange={(fullKeyboard) => changeSettings({ fullKeyboard })} />
          <Check id="sound" label="Play sound" checked={sound} onChange={(on) => player.setSound(on)} />
          <fieldset className="piano">
            <legend>Your piano</legend>
            {connected ? (
              <p className="hint" role="status">Connected: {midi.names.join(', ')}.</p>
            ) : (
              <>
                <button onClick={() => void keyboard.connect()}>Connect a MIDI keyboard</button>
                <p className="hint" role="status">{MIDI_HELP[midi.status]}</p>
                <button disabled={mic === 'starting'} onClick={() => (listening ? microphone.stop() : void microphone.start())}>
                  {listening ? 'Stop the microphone' : 'Use the microphone'}
                </button>
                <p className="hint" role="status">{MIC_HELP[mic]}</p>
              </>
            )}
            {learning && (
              <>
                <Check id="wait" label="Wait for me to play the right notes" checked={settings.wait} onChange={(wait) => changeSettings({ wait })} />
                <p className="hint">Turn Left or Right off to play only that hand. With both on, you play both.</p>
              </>
            )}
          </fieldset>
          {song.parts.length > 1 && (
            <fieldset>
              <legend>Instruments shown</legend>
              {song.parts.map((p) => (
                <Check key={p.id} id={`part-${p.id}`} label={p.name} checked={song.selectedParts.includes(p.id)} onChange={() => togglePart(p.id)} />
              ))}
            </fieldset>
          )}
          <p className="hint">
            {song.tempoIsGuess
              ? `This score has no tempo marking, so 100% speed is set to ${song.tempo} beats per minute.`
              : `100% speed starts at ${Math.round(song.tempo)} quarter notes per minute, as marked in the score.`}
          </p>
        </Dialog>
      )}

      {panel === 'issues' && (
        <Dialog title="Measures to check" onClose={() => setPanel(undefined)}>
          <p className="hint">The notes here don't add up. Compare these measures with the original sheet music.</p>
          <ul className="issues">
            {song.issues.map((issue, i) => (
              <li key={i}><b>Measure {issue.measure}</b> {issue.message}</li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}

function Check({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="check">
      {label}
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
