import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

/**
 * O contexto de tenant precisa ser definido com SET LOCAL dentro da mesma
 * transação de cada consulta (ver seção 11 do plano, RLS). Esta factory não
 * faz isso sozinha — quem chama em apps/api e apps/worker é responsável.
 */
export function createDb(databaseUrl: string) {
  const client = postgres(databaseUrl);
  return drizzle(client, { schema });
}

export type Database = ReturnType<typeof createDb>;
