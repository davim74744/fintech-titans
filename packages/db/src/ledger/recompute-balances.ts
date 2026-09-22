import { accountBalanceDelta } from '@fintech-titans/domain';
import { eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import { journalLines, ledgerAccounts } from '../schema/index.js';

export interface AccountBalance {
  accountId: string;
  balanceCents: bigint;
}

/**
 * Reconstrói o saldo de cada conta somando `journal_lines` do zero, sem
 * tocar em `balance_projections` (T07, seção 10.2: "saldo exibido é
 * projeção reconstruível do ledger"). Prova que a projeção mantida pelo
 * trigger `ledger_apply_line_to_projection` (migração
 * 0003_ledger_invariants.sql) não é uma fonte de verdade paralela — é
 * exatamente o que este replay calcularia. Mesma convenção de sinal
 * (`accountBalanceDelta`) usada pelo trigger em SQL, aqui em TS.
 */
export async function recomputeBalances(
  db: Database,
  organizationId: string,
): Promise<AccountBalance[]> {
  const rows = await db
    .select({
      accountId: ledgerAccounts.id,
      kind: ledgerAccounts.kind,
      direction: journalLines.direction,
      amountCents: journalLines.amountCents,
    })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(journalLines.accountId, ledgerAccounts.id))
    .where(eq(ledgerAccounts.organizationId, organizationId));

  const balances = new Map<string, bigint>();
  for (const row of rows) {
    const delta = accountBalanceDelta(row.kind, row.direction, row.amountCents);
    balances.set(row.accountId, (balances.get(row.accountId) ?? 0n) + delta);
  }

  return [...balances.entries()].map(([accountId, balanceCents]) => ({ accountId, balanceCents }));
}
