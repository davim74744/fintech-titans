import { defineConfig } from 'astro/config';

// Site institucional/docs: build estático, sem adapter (seção 4 do plano).
export default defineConfig({
  output: 'static',
});
