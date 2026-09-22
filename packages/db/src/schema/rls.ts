import { sql } from 'drizzle-orm';

/**
 * Fragmentos SQL das três variáveis de sessão do contexto de RLS (T05, seção
 * 11), compartilhados por todo schema que precisa de política de tenant —
 * antes viviam só em identity.ts; extraídos aqui pra ledger.ts (T07) não
 * duplicar o `sql` template. Ver packages/db/src/context.ts para quem define
 * essas variáveis (`withRequestContext`, via `set_config`).
 */
export const currentUserId = sql`current_setting('app.user_id', true)`;
export const currentTenantId = sql`current_setting('app.tenant_id', true)`;
export const isPlatformStaff = sql`current_setting('app.platform_staff', true) = 'true'`;
