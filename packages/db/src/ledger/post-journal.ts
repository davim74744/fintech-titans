import { type JournalProposal, validateJournalProposal } from '@fintech-titans/domain';
import type { Database } from '../client.js';
import { journalLines, journals } from '../schema/index.js';

export class InvalidJournalError extends Error {
  constructor(public readonly errors: string[]) {
    super(`journal inválido: ${errors.join('; ')}`);
    this.name = 'InvalidJournalError';
  }
}

/**
 * Insere o journal e suas linhas (T07, seção 10.2). Validação de domínio
 * primeiro — barreira 1, evita uma viagem ao banco por algo já óbvio; o
 * trigger `journal_lines_balanced` (migração 0003_ledger_invariants.sql)
 * confirma no COMMIT — barreira 2, definitiva mesmo se este código tiver
 * bug. `db` já precisa estar dentro de `withRequestContext(...)` do
 * chamador (mesmo padrão de organizations.service.ts: quem abre o
 * contexto/transação é quem chama, esta função só insere nele).
 */
export async function postJournal(db: Database, proposal: JournalProposal) {
  const errors = validateJournalProposal(proposal);
  if (errors.length > 0) throw new InvalidJournalError(errors);

  const [journal] = await db
    .insert(journals)
    .values({
      organizationId: proposal.organizationId,
      currency: proposal.currency,
      sourceEventId: proposal.sourceEventId,
    })
    .returning();
  if (!journal) throw new Error('failed to create journal');

  await db.insert(journalLines).values(
    proposal.lines.map((line) => ({
      journalId: journal.id,
      accountId: line.accountId,
      direction: line.direction,
      amountCents: line.amountCents,
    })),
  );

  return journal;
}
