import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React app runs on :5173 and forwards /api to Express on :4000,
// so the browser sees one origin and cookies work exactly as in production.
export default defineConfig({
  plugins: [react()],
  // Screen tests run in a simulated browser.
  test: { environment: 'jsdom', setupFiles: './tests/setup.js' },
  // The street map (MapLibre GL, about 290 KB gzipped) is its own chunk, loaded only when
  // someone opens the map view, so its size does not slow the rest of the app.
  build: { chunkSizeWarningLimit: 1200 },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:4000' },
  },
});
