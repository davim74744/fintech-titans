import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootstrapRuntimeRole } from '@fintech-titans/db';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RUNTIME_ROLE_PASSWORD = 'app-runtime-test-password';

/**
 * Sobe um Postgres real via Testcontainers e aplica as migrations geradas
 * (packages/db/src/migrations) — nada de mock de banco (seção 15 do plano:
 * "Isolamento | Matriz tenant/loja/role em API... banco real").
 *
 * Duas connection strings distintas (T05, seção 11 — "papel runtime sem
 * BYPASSRLS e sem ownership das tabelas"): `connectionUri` é a role dona
 * (`app`, criada pelo Testcontainers, dona das tabelas — só usada aqui pra
 * migrar e fazer o bootstrap da outra role); `runtimeConnectionUri` é a
 * `app_runtime` que a aplicação de verdade usa, sujeita a RLS.
 */
export async function startTestDatabase() {
  const container = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase('app')
    .withUsername('app')
    .withPassword('app')
    .start();

  const connectionUri = container.getConnectionUri();
  const migrationClient = postgres(connectionUri, { max: 1 });
  await migrate(drizzle(migrationClient), {
    migrationsFolder: path.resolve(__dirname, '../../../packages/db/src/migrations'),
  });
  await bootstrapRuntimeRole(migrationClient, RUNTIME_ROLE_PASSWORD);
  await migrationClient.end();

  const runtimeConnectionUri = `postgres://app_runtime:${RUNTIME_ROLE_PASSWORD}@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

  return { container, connectionUri, runtimeConnectionUri };
}
