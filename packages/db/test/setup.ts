import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { bootstrapRuntimeRole } from '../src/bootstrap-runtime-role.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RUNTIME_ROLE_PASSWORD = 'app-runtime-test-password';

/**
 * Mesmo mecanismo de apps/api/test/setup.ts (T04/T05) — duplicado aqui em
 * vez de compartilhado porque hoje só há dois consumidores; extrair vira
 * decisão melhor quando um terceiro precisar (T09, testes de worker).
 * Postgres real via Testcontainers, migrations aplicadas, role `app_runtime`
 * (sujeita a RLS) bootstrapada — nada de mock de banco.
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
    migrationsFolder: path.resolve(__dirname, '../src/migrations'),
  });
  await bootstrapRuntimeRole(migrationClient, RUNTIME_ROLE_PASSWORD);
  await migrationClient.end();

  const runtimeConnectionUri = `postgres://app_runtime:${RUNTIME_ROLE_PASSWORD}@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

  return { container, connectionUri, runtimeConnectionUri };
}
