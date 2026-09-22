import { type Database, schema } from '@fintech-titans/db';
import { and, eq, inArray } from 'drizzle-orm';

const AVAILABLE_CODE = 'payable_available';
const RESERVED_CODE = 'payable_reserved';

/**
 * Provisiona sob demanda as duas contas de ledger que o fluxo de saque
 * precisa (disponível/reservada) — não é o plano de contas de produção
 * (T07/T08: modelo contratual real ainda não fechado), só o par mínimo que
 * ESTA feature usa, isolado aqui em vez de em packages/db/src/ledger (que
 * fica agnóstico de qualquer chart of accounts específico).
 */
export async function ensurePayoutAccounts(
  tx: Database,
  organizationId: string,
): Promise<{ availableAccountId: string; reservedAccountId: string }> {
  const existing = await tx
    .select()
    .from(schema.ledgerAccounts)
    .where(
      and(
        eq(schema.ledgerAccounts.organizationId, organizationId),
        inArray(schema.ledgerAccounts.code, [AVAILABLE_CODE, RESERVED_CODE]),
      ),
    );

  const byCode = new Map(existing.map((a) => [a.code, a]));

  const missing = (
    [
      { code: AVAILABLE_CODE, name: 'Obrigação disponível' },
      { code: RESERVED_CODE, name: 'Obrigação reservada' },
    ] as const
  ).filter((spec) => !byCode.has(spec.code));

  if (missing.length > 0) {
    const created = await tx
      .insert(schema.ledgerAccounts)
      .values(
        missing.map((spec) => ({
          organizationId,
          kind: 'liability' as const,
          code: spec.code,
          name: spec.name,
          currency: 'BRL',
        })),
      )
      .returning();
    for (const account of created) byCode.set(account.code, account);
  }

  const availableAccountId = byCode.get(AVAILABLE_CODE)?.id;
  const reservedAccountId = byCode.get(RESERVED_CODE)?.id;
  if (!availableAccountId || !reservedAccountId) {
    throw new Error('falha ao provisionar contas de ledger do fluxo de saque');
  }

  return { availableAccountId, reservedAccountId };
}
