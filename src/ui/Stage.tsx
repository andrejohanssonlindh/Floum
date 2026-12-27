import { useEffect, useRef } from 'react';
import type { Player } from '../player/player';
import { draw, readColors, type Scene } from './draw';

type Props = Omit<Scene, 'colors'> & { player: Player };

/** The falling notes and the keyboard, redrawn every frame. */
export function Stage({ player, ...scene }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const g = canvas.getContext('2d')!;
    let colors = readColors();
    let frame = 0;

    const recolor = () => {
      colors = readColors();
    };
    const darkMode = matchMedia('(prefers-color-scheme: dark)');
    darkMode.addEventListener('change', recolor);
    const themeWatcher = new MutationObserver(recolor);
    themeWatcher.observe(document.documentElement, { attributeFilter: ['data-theme'] });

    const render = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = devicePixelRatio || 1;
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (w && h) {
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        draw(g, width, height, { ...sceneRef.current, colors }, player.heard());
      }
      frame = requestAnimationFrame(render);
    };
    render();
    return () => {
      cancelAnimationFrame(frame);
      darkMode.removeEventListener('change', recolor);
      themeWatcher.disconnect();
    };
  }, [player]);

  return (
    <canvas ref={canvasRef} className="stage" role="img" aria-label={`Falling notes for ${scene.song.title}. Tap to play or pause.`}
      onClick={() => player.toggle()} />
  );
}
