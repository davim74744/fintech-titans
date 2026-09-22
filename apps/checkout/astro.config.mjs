import node from '@astrojs/node';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

// Checkout público: SSR, sem ClientRouter (seção 4/5 do plano) — o fluxo de
// pagamento evita transições client-side. HTML com dados de pagamento usa
// no-store (ver PaymentLayout.astro).
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [react()],
  server: { port: 4321 },
});
