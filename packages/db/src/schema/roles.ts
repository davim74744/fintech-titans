import { pgRole } from 'drizzle-orm/pg-core';

/**
 * Role de runtime da aplicação (T05, seção 11: "papel runtime sem BYPASSRLS
 * e sem ownership das tabelas"). `apps/api`/`apps/worker` conectam como esta
 * role, não como a role dona das tabelas/migrations — RLS não protege nada
 * se o runtime tiver BYPASSRLS ou for dono da tabela (dono ignora RLS por
 * padrão no Postgres). `inherit: true` (default) e sem createDb/createRole:
 * privilégios mínimos, concedidos explicitamente via GRANT numa migration.
 */
export const appRuntimeRole = pgRole('app_runtime');
