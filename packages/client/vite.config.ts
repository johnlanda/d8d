import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // listen on the LAN so players at the table can connect
    port: 5173,
    strictPort: true,
    proxy: {
      // xfwd: forward the real client address so the server can tell the host machine from players.
      '/ws': { target: 'ws://localhost:3001', ws: true, xfwd: true },
      '/api': { target: 'http://localhost:3001', xfwd: true },
    },
  },
});
