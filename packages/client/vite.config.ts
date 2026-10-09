import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // listen on the LAN so players at the table can connect
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': { target: 'ws://localhost:3001', ws: true },
    },
  },
});
