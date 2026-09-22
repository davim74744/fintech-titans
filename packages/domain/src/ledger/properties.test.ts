import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { JournalLine, JournalProposal, LedgerAccountKind } from './index.js';
import { accountBalanceDelta, isBalanced, validateJournalProposal } from './index.js';

const line = (direction: JournalLine['direction'], amountCents: bigint): JournalLine => ({
  accountId: 'acc',
  direction,
  amountCents,
});

const baseJournal = (lines: JournalLine[]): JournalProposal => ({
  organizationId: 'org',
  currency: 'BRL',
  sourceEventId: 'evt-1',
  lines,
});

/**
 * T07, seção "Validação": "properties e tentativas diretas de journal
 * desbalanceado/mutação". Estas propriedades cobrem o lado do domínio (antes
 * do banco); as tentativas diretas contra o banco (trigger/RLS) ficam em
 * apps/api/test/ledger.integration.test.ts.
 */
describe('isBalanced / validateJournalProposal — propriedades', () => {
  it('qualquer journal com uma linha de débito e uma de crédito de mesmo valor está balanceado e válido', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: 1_000_000_000n }), (amount) => {
        const journal = baseJournal([line('debit', amount), line('credit', amount)]);
        expect(isBalanced(journal)).toBe(true);
        expect(validateJournalProposal(journal)).toEqual([]);
      }),
    );
  });

  it('qualquer journal onde a soma dos débitos difere da soma dos créditos é rejeitado', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 1_000_000_000n }),
        fc.bigInt({ min: 1n, max: 1_000_000_000n }),
        (debitAmount, delta) => {
          const creditAmount = debitAmount + delta + 1n; // sempre diferente
          const journal = baseJournal([line('debit', debitAmount), line('credit', creditAmount)]);
          expect(isBalanced(journal)).toBe(false);
          expect(validateJournalProposal(journal)).not.toEqual([]);
        },
      ),
    );
  });

  it('journals com N linhas de débito e M de crédito, mesma soma total dos dois lados, sempre balanceiam', () => {
    fc.assert(
      fc.property(
        fc.array(fc.bigInt({ min: 1n, max: 100_000n }), { minLength: 1, maxLength: 10 }),
        fc.array(fc.bigInt({ min: 1n, max: 100_000n }), { minLength: 1, maxLength: 10 }),
        (debitAmounts, creditWeights) => {
          const total = debitAmounts.reduce((sum, a) => sum + a, 0n);
          // Distribui o mesmo total entre as linhas de crédito, ajustando a
          // última pra fechar exatamente (evita depender de allocate aqui).
          const creditSum = creditWeights.reduce((sum, a) => sum + a, 0n);
          const scale = creditSum === 0n ? 0n : total / creditSum;
          const creditAmounts = creditWeights.map((w) => w * scale);
          const allocated = creditAmounts.reduce((sum, a) => sum + a, 0n);
          const lastIndex = creditAmounts.length - 1;
          creditAmounts[lastIndex] = (creditAmounts[lastIndex] ?? 0n) + (total - allocated);

          const journal = baseJournal([
            ...debitAmounts.map((a) => line('debit', a)),
            ...creditAmounts.filter((a) => a > 0n).map((a) => line('credit', a)),
          ]);
          fc.pre(journal.lines.length >= 2);
          expect(isBalanced(journal)).toBe(true);
        },
      ),
    );
  });

  it('journal com menos de 2 linhas é sempre rejeitado, mesmo se "balanceado" trivialmente', () => {
    const empty = baseJournal([]);
    expect(validateJournalProposal(empty)).toContain('journal precisa de pelo menos 2 linhas');

    const single = baseJournal([line('debit', 100n)]);
    expect(validateJournalProposal(single)).toContain('journal precisa de pelo menos 2 linhas');
  });

  it('linha com amountCents <= 0 é sempre rejeitada', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -1_000_000n, max: 0n }), (amount) => {
        const journal = baseJournal([
          line('debit', 100n),
          line('credit', 100n - amount),
          line('debit', amount),
        ]);
        expect(validateJournalProposal(journal)).toContain(
          'toda linha de journal precisa de amountCents positivo',
        );
      }),
    );
  });
});

describe('accountBalanceDelta', () => {
  const kinds: LedgerAccountKind[] = ['asset', 'liability', 'revenue'];

  it('débito em conta de ativo aumenta o saldo; débito em passivo/receita diminui', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...kinds),
        fc.bigInt({ min: 1n, max: 1_000_000n }),
        (kind, amount) => {
          const delta = accountBalanceDelta(kind, 'debit', amount);
          expect(delta).toBe(kind === 'asset' ? amount : -amount);
        },
      ),
    );
  });

  it('crédito em conta de ativo diminui o saldo; crédito em passivo/receita aumenta', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...kinds),
        fc.bigInt({ min: 1n, max: 1_000_000n }),
        (kind, amount) => {
          const delta = accountBalanceDelta(kind, 'credit', amount);
          expect(delta).toBe(kind === 'asset' ? -amount : amount);
        },
      ),
    );
  });

  it('débito e crédito do mesmo valor na mesma conta sempre se cancelam', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...kinds),
        fc.bigInt({ min: 1n, max: 1_000_000n }),
        (kind, amount) => {
          const net =
            accountBalanceDelta(kind, 'debit', amount) +
            accountBalanceDelta(kind, 'credit', amount);
          expect(net).toBe(0n);
        },
      ),
    );
  });
});
