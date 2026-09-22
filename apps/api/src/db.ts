import { createDb } from '@fintech-titans/db';

/**
 * Conexão única do processo, compartilhada entre o adapter do Better Auth
 * (src/auth/auth-config.ts) e os módulos de domínio (organizations, stores).
 * Contexto de tenant via SET LOCAL entra em T05 — nenhuma query aqui ainda
 * define isolamento de RLS.
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL não definida');
}

export const db = createDb(databaseUrl);
