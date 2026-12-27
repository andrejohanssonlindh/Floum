import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

// `--mode single` packs the whole app into one HTML file that opens without a server.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
  // The scanning server, started on its own while developing.
  server: { proxy: { '/api': 'http://localhost:8000' } },
  test: { environment: 'jsdom' },
}));
