import { useEffect, useState, useSyncExternalStore, type DragEvent } from 'react';
import { examples } from './examples';
import { Player } from './player/player';
import { scoreText } from './score/file';
import { parseMusicXml, ScoreError } from './score/musicxml';
import type { Song } from './score/types';
import { Dialog } from './ui/Dialog';
import { useSettings, useWakeLock, type Theme } from './ui/settings';
import { Stage } from './ui/Stage';
import { Transport } from './ui/Transport';

const player = new Player();
const firstSong = parseMusicXml(examples[0].xml);
player.load(firstSong);

export function App() {
  const [score, setScore] = useState<{ xml: string; song: Song }>({ xml: examples[0].xml, song: firstSong });
  const [panel, setPanel] = useState<'songs' | 'settings' | 'issues'>();
  const [error, setError] = useState('');
  const [settings, changeSettings] = useSettings();
  const { playing, sound, hands } = useSyncExternalStore(player.subscribe, player.getState);
  const { song } = score;
  useWakeLock(playing);

  const show = (xml: string, options?: Parameters<typeof parseMusicXml>[1]) => {
    const next = parseMusicXml(xml, options);
    player.load(next);
    setScore({ xml, song: next });
    setError('');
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
        {song.issues.length > 0 && (
          <button className="warn" onClick={() => setPanel('issues')}>
            {song.issues.length} to check
          </button>
        )}
        <button onClick={() => setPanel('songs')}>Songs</button>
        <button onClick={() => setPanel('settings')}>Settings</button>
      </header>

      <Stage player={player} song={song} hands={hands}
        noteNames={settings.noteNames} fullKeyboard={settings.fullKeyboard} />
      <Transport player={player} song={song} />

      {panel === 'songs' && (
        <Dialog title="Songs" onClose={() => { setPanel(undefined); setError(''); }}>
          <label className="file">
            Open a MusicXML file
            <input id="score-file" type="file" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <p className="hint">Files ending in .musicxml, .mxl or .xml, from MuseScore and most notation apps. Your file stays on this device.</p>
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
