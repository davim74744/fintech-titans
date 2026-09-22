import { sql } from 'drizzle-orm';
import type { Database } from './client.js';

/**
 * Contexto de tenant/usuário para RLS (T05, seção 11: "contexto tenant com
 * SET LOCAL em transação e pooling testado; jobs não herdam tenant de uma
 * execução anterior"). Usa `set_config(..., true)` em vez do comando `SET
 * LOCAL` diretamente porque `set_config` é uma função normal — aceita bind
 * parameter, então o valor nunca é interpolado como texto SQL cru (sem
 * risco de injeção, mesmo que userId/organizationId um dia venham de uma
 * fonte menos confiável). `true` no terceiro argumento = escopo da
 * transação atual só, reseta sozinho no commit/rollback — por isso TUDO
 * aqui roda dentro de `db.transaction`, nunca fora.
 */
export interface RequestContext {
  userId: string;
  organizationId?: string;
  platformStaff?: boolean;
}

export async function withRequestContext<T>(
  db: Database,
  context: RequestContext,
  callback: (tx: Database) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${context.userId}, true)`);
    await tx.execute(
      sql`select set_config('app.tenant_id', ${context.organizationId ?? ''}, true)`,
    );
    await tx.execute(
      sql`select set_config('app.platform_staff', ${context.platformStaff ? 'true' : 'false'}, true)`,
    );
    return callback(tx as unknown as Database);
  });
}
