import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const fromHere = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // listen on the LAN so players at the table can connect
    port: 5173,
    strictPort: true,
    fs: {
      // The dev server is reachable by every player on the LAN. By default Vite serves any file under
      // the workspace root, which includes `data/` (unfiltered session events and snapshots, i.e. every
      // whisper). Serve only what the client actually imports.
      strict: true,
      allow: [fromHere('.'), fromHere('../engine'), fromHere('../content'), fromHere('../../node_modules')],
      deny: ['**/data/**', '**/sessions/**', '**/*.ndjson', '**/snapshot.json', '**/meta.json', '.env', '.env.*', '*.{crt,pem}'],
    },
    proxy: {
      // xfwd: forward the real client address so the server can tell the host machine from players.
      '/ws': { target: 'ws://localhost:3001', ws: true, xfwd: true },
      '/api': { target: 'http://localhost:3001', xfwd: true },
    },
  },
});
