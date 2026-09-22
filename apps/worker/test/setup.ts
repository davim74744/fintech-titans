import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootstrapRuntimeRole } from '@fintech-titans/db';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RUNTIME_ROLE_PASSWORD = 'app-runtime-test-password';

/**
 * Mesmo mecanismo de packages/db/test/setup.ts (T07/T08) — duplicado por
 * enquanto (só o terceiro consumidor justificaria extrair). Postgres real
 * via Testcontainers, migrations aplicadas, role `app_runtime` bootstrapada,
 * MAIS Redis real (T09: relay/processor precisam de uma fila de verdade,
 * não fake — "perda de Redis" só é testável contra um Redis real).
 */
export async function startTestInfra() {
  const [pgContainer, redisContainer] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine')
      .withDatabase('app')
      .withUsername('app')
      .withPassword('app')
      .start(),
    new RedisContainer('redis:8-alpine').start(),
  ]);

  const connectionUri = pgContainer.getConnectionUri();
  const migrationClient = postgres(connectionUri, { max: 1 });
  await migrate(drizzle(migrationClient), {
    migrationsFolder: path.resolve(__dirname, '../../../packages/db/src/migrations'),
  });
  await bootstrapRuntimeRole(migrationClient, RUNTIME_ROLE_PASSWORD);
  await migrationClient.end();

  const runtimeConnectionUri = `postgres://app_runtime:${RUNTIME_ROLE_PASSWORD}@${pgContainer.getHost()}:${pgContainer.getPort()}/${pgContainer.getDatabase()}`;

  return {
    pgContainer,
    redisContainer,
    connectionUri,
    runtimeConnectionUri,
    redisUrl: redisContainer.getConnectionUrl(),
  };
}
