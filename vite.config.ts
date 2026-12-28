import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

const songFiles = () =>
  readdirSync('songs').filter((name) => /\.(musicxml|mxl|xml)$/i.test(name)).sort((a, b) => a.localeCompare(b));

/** Puts the files in `songs` next to the app, with a list of them, so that adding a file is all it takes. */
const songs = (): Plugin => ({
  name: 'floum-songs',
  generateBundle() {
    for (const name of songFiles()) this.emitFile({ type: 'asset', fileName: `songs/${name}`, source: readFileSync(`songs/${name}`) });
    this.emitFile({ type: 'asset', fileName: 'songs/songs.json', source: JSON.stringify(songFiles()) });
  },
  // While developing, Vite serves the songs themselves straight from the folder.
  configureServer(server) {
    server.middlewares.use('/songs/songs.json', (_, answer) => {
      answer.setHeader('Content-Type', 'application/json');
      answer.end(JSON.stringify(songFiles()));
    });
  },
});

// `--mode single` packs the whole app into one HTML file that opens without a server.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react(), songs()],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
  // The scanning server, started on its own while developing.
  server: { proxy: { '/api': 'http://localhost:8000' } },
  test: { environment: 'jsdom' },
}));
