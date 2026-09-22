import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { bootstrapRuntimeRole } from '../src/bootstrap-runtime-role.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Achado real (verificação estrutural pós-login, cruzando docs/adr/003-rls.md
 * com infra/compose.yml): a ADR afirma "a aplicação inteira conecta como
 * `app_runtime` — nunca como a role dona", mas o `compose.yml` conectava
 * `api`/`worker` direto como `app` (a role DONA das tabelas, criada pelo
 * `POSTGRES_USER` do container) — dono ignora RLS por padrão no Postgres, e
 * nenhuma tabela usa `FORCE ROW LEVEL SECURITY`. `bootstrapRuntimeRole`
 * (dá LOGIN+senha real pra `app_runtime`, criada só como role "nua" pela
 * migration 0001) só era chamado pelos testes de integração
 * (`test/setup.ts` de cada pacote, mesmo padrão deste arquivo) — nunca pelo compose.
 *
 * Este script roda os dois passos que faltavam pro compose de verdade,
 * contra o Postgres real do serviço `postgres` (não Testcontainers): aplica
 * as migrations (via API programática do Drizzle, não a CLI, pra não
 * depender de `drizzle.config.ts` resolvendo path dentro do container) e
 * bootstrapa `app_runtime` — depois disso, `api`/`worker` já podem conectar
 * como `app_runtime` de verdade, sujeitos a RLS, igual ADR 003 descreve.
 */
async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  const runtimePassword = process.env.APP_RUNTIME_PASSWORD;
  if (!ownerUrl) throw new Error('DATABASE_OWNER_URL não definida');
  if (!runtimePassword) throw new Error('APP_RUNTIME_PASSWORD não definida');

  const sql = postgres(ownerUrl, { max: 1 });
  await migrate(drizzle(sql), { migrationsFolder: path.resolve(__dirname, '../src/migrations') });
  await bootstrapRuntimeRole(sql, runtimePassword);
  await sql.end();

  console.log('migrations aplicadas e app_runtime bootstrapada com sucesso');
}

await main();
