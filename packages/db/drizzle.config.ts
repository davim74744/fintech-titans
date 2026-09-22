import { defineConfig } from 'drizzle-kit';

// Achado real (auditoria de segurança do login, item 7/8, encontrado ao
// aplicar a migration desta mesma sessão): `DATABASE_URL` resolve pra
// `app_runtime` (ver docs/adr/003-rls.md) — role sem privilégio pra
// `CREATE SCHEMA`/DDL, então `drizzle-kit migrate` falhava com "permission
// denied for database app" (mensagem real, não hipotética). `db:generate`
// não sofre (só diffa contra os arquivos de migration), mas `db:migrate`
// precisa da role dona das tabelas — mesma `DATABASE_OWNER_URL` já usada em
// `apps/api/scripts/bootstrap-platform-admin.ts`.
export default defineConfig({
  schema: './src/schema',
  out: './src/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_OWNER_URL ?? process.env.DATABASE_URL ?? '',
  },
});
