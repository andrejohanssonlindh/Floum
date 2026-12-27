import { useEffect, useRef, useSyncExternalStore } from 'react';
import { LEAD_IN, type Player } from '../player/player';
import type { Song } from '../score/types';

const time = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function Transport({ player, song }: { player: Player; song: Song }) {
  const { playing, speed, hands } = useSyncExternalStore(player.subscribe, player.getState);
  const seekRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<HTMLOutputElement>(null);

  // The slider follows the music outside React, so the page isn't re-rendered every frame.
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      const now = player.now();
      if (seekRef.current) seekRef.current.value = String(now);
      const label = `${time(now)} / ${time(song.durationSec)}`;
      if (clockRef.current && clockRef.current.textContent !== label) clockRef.current.textContent = label;
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [player, song]);

  return (
    <footer className="transport">
      <div className="seek">
        <input id="seek" ref={seekRef} type="range" aria-label="Position in the song" min={-LEAD_IN} max={song.durationSec}
          step="any" defaultValue={-LEAD_IN} onInput={(e) => player.seek(e.currentTarget.valueAsNumber)} />
        <output ref={clockRef} />
      </div>
      <div className="buttons">
        <button className="play" onClick={() => player.toggle()} aria-label={playing ? 'Pause' : 'Play'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l14 8-14 8z'} />
          </svg>
        </button>
        <button onClick={() => player.seek(-LEAD_IN)}>Restart</button>
      </div>
      <label className="speed">
        <span>Speed <b>{Math.round(speed * 100)}%</b></span>
        <input id="speed" type="range" min="20" max="150" step="5" value={Math.round(speed * 100)}
          onChange={(e) => player.setSpeed(e.target.valueAsNumber / 100)} />
      </label>
      <div className="hands" role="group" aria-label="Hands to play">
        {(['left', 'right'] as const).map((hand) => (
          <button key={hand} className={`hand ${hand}`} aria-pressed={hands[hand]}
            onClick={() => player.setHand(hand, !hands[hand])}>
            {hand === 'left' ? 'Left' : 'Right'}
          </button>
        ))}
      </div>
    </footer>
  );
}
