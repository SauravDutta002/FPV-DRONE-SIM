import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** One fingerprint per map, over all its files: they only work together, so a browser must never mix an old one with a new one. */
function mapVersions() {
  const pub = new URL('./public/', import.meta.url), sets = { valley: ['terrain.bin'] };
  for (const f of readdirSync(new URL('maps/', pub)).sort()) (sets[f.split(/[-.]/)[0]] ||= []).push('maps/' + f);
  for (const f of readdirSync(new URL('places/', pub)).sort()) (sets['places/' + f] ||= []).push('places/' + f);
  return Object.fromEntries(Object.entries(sets).map(([id, files]) => { const h = createHash('sha256'); for (const f of files) h.update(readFileSync(new URL(f, pub))); return [id, h.digest('hex').slice(0, 10)]; }));
}

export default defineConfig({
  plugins: [react()],
  define: { __VERSIONS__: JSON.stringify(mapVersions()) },
  server: { port: 5173, proxy: { '/beat': 'http://localhost:8787', '/account': 'http://localhost:8787', '/feedback': 'http://localhost:8787', '/admin': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
