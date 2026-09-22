import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Em produção o Caddy encaminha /api para o Nest; espelhar isso no dev.
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
});
