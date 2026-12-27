import { useEffect, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  theme: Theme;
  noteNames: boolean;
  fullKeyboard: boolean;
  /** Pause at each note until it is played on the connected keyboard. */
  wait: boolean;
}

const KEY = 'floum.settings';
const DEFAULTS: Settings = { theme: 'system', noteNames: true, fullKeyboard: false, wait: true };

// Storage can be missing or blocked, for example in private browsing; the defaults do then.
function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(load);
  const change = (update: Partial<Settings>) => {
    const next = { ...settings, ...update };
    setSettings(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Still applies until the page is closed.
    }
  };
  useEffect(() => {
    if (settings.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);
  return [settings, change] as const;
}

/** Stops a phone or tablet from going to sleep while both hands are on the piano. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let released = false;
    let lock: WakeLockSentinel | undefined;
    navigator.wakeLock.request('screen').then(
      (l) => {
        if (released) void l.release();
        else lock = l;
      },
      () => {}, // Refused on low battery; playing goes on regardless.
    );
    return () => {
      released = true;
      void lock?.release();
    };
  }, [active]);
}
