import { eq, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { balanceProjections } from '../schema/index.js';
import { postJournal } from './post-journal.js';

export class InsufficientFundsError extends Error {
  constructor(
    public readonly accountId: string,
    public readonly available: bigint,
    public readonly requested: bigint,
  ) {
    super(`saldo insuficiente na conta ${accountId}: disponível ${available}, pedido ${requested}`);
    this.name = 'InsufficientFundsError';
  }
}

/**
 * Reserva de saldo (T08, seção 10.3, passos 1–3): serializa concorrência na
 * MESMA conta, confere disponível e move o valor de uma conta "disponível"
 * pra uma conta "reservada" via journal — o próprio journal (T07) é o
 * mecanismo de reserva, não uma segunda tabela de saldo paralela.
 *
 * Travamento via `pg_advisory_xact_lock`, NÃO `SELECT ... FOR UPDATE`
 * (achado real, reproduzido contra Postgres via Testcontainers): a política
 * de RLS de `balance_projections` (`balance_projections_read_tenant_or_staff`)
 * usa uma subquery pra `ledger_accounts` — e `FOR UPDATE` combinado com uma
 * política de SELECT que referencia OUTRA tabela via subquery faz o
 * Postgres devolver silenciosamente zero linhas, sem erro nenhum
 * (confirmado: a mesma consulta sem `FOR UPDATE` retorna a linha
 * normalmente). Advisory lock não é uma trava de linha — não passa pelo
 * mecanismo de RLS de jeito nenhum — e libera sozinho no fim da transação
 * (`_xact_`), igual `FOR UPDATE` faria. `hashtext` faz hash do UUID da
 * conta num int4; colisão entre contas diferentes só serializaria demais
 * (nunca de menos), sem risco de corretude.
 */
export async function reserveFunds(
  db: Database,
  params: {
    organizationId: string;
    availableAccountId: string;
    reservedAccountId: string;
    amountCents: bigint;
    sourceEventId: string;
  },
) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${params.availableAccountId}))`);

  const [row] = await db
    .select({ balanceCents: balanceProjections.balanceCents })
    .from(balanceProjections)
    .where(eq(balanceProjections.accountId, params.availableAccountId));

  const available = row?.balanceCents ?? 0n;
  if (available < params.amountCents) {
    throw new InsufficientFundsError(params.availableAccountId, available, params.amountCents);
  }

  return postJournal(db, {
    organizationId: params.organizationId,
    currency: 'BRL',
    sourceEventId: params.sourceEventId,
    lines: [
      { accountId: params.availableAccountId, direction: 'debit', amountCents: params.amountCents },
      { accountId: params.reservedAccountId, direction: 'credit', amountCents: params.amountCents },
    ],
  });
}

/** Compensação (T08): devolve o valor reservado pra conta disponível — novo journal, nunca edita o de reserva. */
export async function releaseFunds(
  db: Database,
  params: {
    organizationId: string;
    availableAccountId: string;
    reservedAccountId: string;
    amountCents: bigint;
    sourceEventId: string;
  },
) {
  return postJournal(db, {
    organizationId: params.organizationId,
    currency: 'BRL',
    sourceEventId: params.sourceEventId,
    lines: [
      { accountId: params.reservedAccountId, direction: 'debit', amountCents: params.amountCents },
      {
        accountId: params.availableAccountId,
        direction: 'credit',
        amountCents: params.amountCents,
      },
    ],
  });
}
