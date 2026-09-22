/**
 * Tipos e invariantes puros do ledger (T07, seção 10.2 do plano). Sem I/O —
 * o banco (packages/db/src/schema/ledger.ts + migração
 * 0003_ledger_invariants.sql) é a barreira final e definitiva; isto aqui é a
 * primeira barreira, pra rejeitar um journal claramente inválido antes de
 * gastar uma viagem ao banco, igual `authorize()` faz pra autorização.
 *
 * Sem `providerAccountId` no journal: o plano de contas de conta de parceiro
 * depende do modelo contratual ainda não fechado (T07, "Dependências":
 * "modelo financeiro contratual fechado para lançamentos reais") — não
 * presumido aqui. `organizationId` é só o tenant, igual toda outra tabela.
 */
import type { Cents } from '@fintech-titans/money';

export type LedgerAccountKind = 'asset' | 'liability' | 'revenue';
export type JournalLineDirection = 'debit' | 'credit';

export interface JournalLine {
  accountId: string;
  direction: JournalLineDirection;
  amountCents: Cents;
}

export interface JournalProposal {
  organizationId: string;
  currency: string;
  sourceEventId: string;
  lines: JournalLine[];
}

/** Soma de débitos == soma de créditos. Mesma checagem que o banco refaz por trigger — não substitui, antecipa. */
export function isBalanced(journal: Pick<JournalProposal, 'lines'>): boolean {
  const debits = journal.lines
    .filter((l) => l.direction === 'debit')
    .reduce((sum, l) => sum + l.amountCents, 0n);
  const credits = journal.lines
    .filter((l) => l.direction === 'credit')
    .reduce((sum, l) => sum + l.amountCents, 0n);
  return debits === credits;
}

/**
 * Validação estrutural completa de uma proposta de journal, antes de
 * qualquer INSERT. Negar por padrão: lista vazia de erros é a única forma
 * de "válido" — não há caminho que autorize implicitamente.
 */
export function validateJournalProposal(journal: JournalProposal): string[] {
  const errors: string[] = [];

  if (journal.lines.length < 2) {
    errors.push('journal precisa de pelo menos 2 linhas');
  }
  if (journal.lines.some((l) => l.amountCents <= 0n)) {
    errors.push('toda linha de journal precisa de amountCents positivo');
  }
  if (!journal.sourceEventId) {
    errors.push('sourceEventId é obrigatório (idempotência do fato de origem)');
  }
  if (!isBalanced(journal)) {
    errors.push('débitos e créditos precisam somar o mesmo valor');
  }

  return errors;
}

/**
 * Delta de saldo que uma linha causa na conta, pela convenção contábil
 * normal (seção 10.2: "débito aumenta ativo; crédito aumenta passivo" —
 * aqui generalizado pra passivo/receita, que têm saldo normal credor).
 * Mesma lógica do trigger `ledger_apply_line_to_projection` em SQL — fonte
 * única da convenção do lado TS, usada tanto por
 * packages/db/src/ledger/recompute-balances.ts (replay) quanto por testes
 * que verificam o trigger contra este modelo.
 */
export function accountBalanceDelta(
  kind: LedgerAccountKind,
  direction: JournalLineDirection,
  amountCents: Cents,
): Cents {
  const increasesBalance =
    (kind === 'asset' && direction === 'debit') || (kind !== 'asset' && direction === 'credit');
  return increasesBalance ? amountCents : -amountCents;
}
