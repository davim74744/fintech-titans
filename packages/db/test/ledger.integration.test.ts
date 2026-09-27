import { randomUUID } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/client.js';
import { withRequestContext } from '../src/context.js';
import { postJournal } from '../src/ledger/post-journal.js';
import { recomputeBalances } from '../src/ledger/recompute-balances.js';
import * as schema from '../src/schema/index.js';
import { balanceProjections, ledgerAccounts } from '../src/schema/index.js';
import { startTestDatabase } from './setup.js';

/**
 * T07 fim a fim contra Postgres real — sem mocks. Cobre exatamente o que a
 * tarefa pede (seção "Validação"): properties já vivem em
 * packages/money e packages/domain (sem banco); aqui são as "tentativas
 * diretas de journal desbalanceado/mutação" e a prova de que a projeção é
 * reconstruível (replay == balance_projections).
 *
 * Fixture ilustrativa (seção 10.2 do plano, tabela de exemplo) — não é o
 * plano de contas de produção, que depende do modelo contratual ainda não
 * fechado (ver docs/adr/005-ledger.md).
 */

let container: StartedPostgreSqlContainer;
let db: ReturnType<typeof createDb>;
let ownerDb: ReturnType<typeof createDb>;

const userId = randomUUID();
const organizationId = randomUUID();
let receivableAccountId: string;
let payableAccountId: string;
let feeRevenueAccountId: string;

beforeAll(async () => {
  const database = await startTestDatabase();
  container = database.container;
  db = createDb(database.runtimeConnectionUri);
  ownerDb = createDb(database.connectionUri);

  // Seed fora de RLS (conexão dona) — mesmo padrão de
  // rls-tenant-isolation.integration.test.ts em apps/api: usuário e
  // organização não são o alvo deste teste.
  await ownerDb.insert(schema.user).values({
    id: userId,
    name: 'Owner',
    email: 'ledger-owner@example.com',
    phone: '5511999999999',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await ownerDb.insert(schema.organizations).values({ id: organizationId, name: 'Org Ledger' });
  await ownerDb.insert(schema.memberships).values({ organizationId, userId, role: 'owner' });

  const accounts = await withRequestContext(db, { userId, organizationId }, (tx) =>
    tx
      .insert(ledgerAccounts)
      .values([
        {
          organizationId,
          kind: 'asset',
          code: 'receivable',
          name: 'A receber do parceiro',
          currency: 'BRL',
        },
        {
          organizationId,
          kind: 'liability',
          code: 'payable',
          name: 'Obrigação disponível',
          currency: 'BRL',
        },
        {
          organizationId,
          kind: 'revenue',
          code: 'fee',
          name: 'Receita de tarifa',
          currency: 'BRL',
        },
      ])
      .returning(),
  );
  receivableAccountId = accounts.find((a) => a.code === 'receivable')?.id ?? '';
  payableAccountId = accounts.find((a) => a.code === 'payable')?.id ?? '';
  feeRevenueAccountId = accounts.find((a) => a.code === 'fee')?.id ?? '';
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

describe('postJournal — caminho feliz', () => {
  it('posta um recebimento balanceado (3 linhas) e a projeção reflete o saldo correto', async () => {
    await withRequestContext(db, { userId, organizationId }, (tx) =>
      postJournal(tx, {
        organizationId,
        currency: 'BRL',
        sourceEventId: 'payment:pay_1:received',
        lines: [
          { accountId: receivableAccountId, direction: 'debit', amountCents: 10_000n },
          { accountId: payableAccountId, direction: 'credit', amountCents: 9_800n },
          { accountId: feeRevenueAccountId, direction: 'credit', amountCents: 200n },
        ],
      }),
    );

    const projections = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx.select().from(balanceProjections),
    );
    const byAccount = new Map(projections.map((p) => [p.accountId, p.balanceCents]));

    expect(byAccount.get(receivableAccountId)).toBe(10_000n);
    expect(byAccount.get(payableAccountId)).toBe(9_800n);
    expect(byAccount.get(feeRevenueAccountId)).toBe(200n);
  });

  it('sourceEventId duplicado é rejeitado (idempotência do fato de origem)', async () => {
    await expect(
      withRequestContext(db, { userId, organizationId }, (tx) =>
        postJournal(tx, {
          organizationId,
          currency: 'BRL',
          sourceEventId: 'payment:pay_1:received', // mesmo do teste anterior
          lines: [
            { accountId: receivableAccountId, direction: 'debit', amountCents: 1n },
            { accountId: payableAccountId, direction: 'credit', amountCents: 1n },
          ],
        }),
      ),
    ).rejects.toThrow();
  });

  it('replay a partir de journal_lines reconstrói exatamente a mesma projeção (saldo é reconstruível)', async () => {
    const [projections, replay] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      Promise.all([tx.select().from(balanceProjections), recomputeBalances(tx, organizationId)]),
    );

    const projected = new Map(projections.map((p) => [p.accountId, p.balanceCents]));
    const recomputed = new Map(replay.map((r) => [r.accountId, r.balanceCents]));

    expect(recomputed).toEqual(projected);
  });
});

describe('journal_lines_balanced — trigger rejeita journal desbalanceado', () => {
  it('INSERT direto (fora de postJournal) com débito != crédito é rejeitado só no COMMIT', async () => {
    let error: unknown;
    try {
      await withRequestContext(db, { userId, organizationId }, async (tx) => {
        const [journal] = await tx
          .insert(schema.journals)
          .values({ organizationId, currency: 'BRL', sourceEventId: 'attack:unbalanced-1' })
          .returning();
        if (!journal) throw new Error('seed failed');
        await tx.insert(schema.journalLines).values([
          {
            journalId: journal.id,
            accountId: receivableAccountId,
            direction: 'debit',
            amountCents: 500n,
          },
          {
            journalId: journal.id,
            accountId: payableAccountId,
            direction: 'credit',
            amountCents: 400n,
          },
        ]);
      });
    } catch (caught) {
      error = caught;
    }
    expect(String((error as { cause?: unknown } | undefined)?.cause ?? error)).toMatch(
      /desbalanceado/i,
    );
  });

  it('journal com uma linha só é rejeitado (mínimo de 2)', async () => {
    let error: unknown;
    try {
      await withRequestContext(db, { userId, organizationId }, async (tx) => {
        const [journal] = await tx
          .insert(schema.journals)
          .values({ organizationId, currency: 'BRL', sourceEventId: 'attack:single-line' })
          .returning();
        if (!journal) throw new Error('seed failed');
        await tx.insert(schema.journalLines).values([
          {
            journalId: journal.id,
            accountId: receivableAccountId,
            direction: 'debit',
            amountCents: 500n,
          },
        ]);
      });
    } catch (caught) {
      error = caught;
    }
    expect(String((error as { cause?: unknown } | undefined)?.cause ?? error)).toMatch(
      /pelo menos 2 linhas/i,
    );
  });
});

describe('journals/journal_lines são append-only — mutação direta é rejeitada', () => {
  it('UPDATE em journal_lines publicada é rejeitado, mesmo pela role dona das tabelas', async () => {
    const [line] = await ownerDb.select().from(schema.journalLines).limit(1);
    expect(line).toBeDefined();

    let error: unknown;
    try {
      await ownerDb
        .update(schema.journalLines)
        .set({ amountCents: 1n })
        .where(eq(schema.journalLines.id, line?.id ?? ''));
    } catch (caught) {
      error = caught;
    }
    // A mensagem do Postgres vem em `.cause` (DrizzleQueryError só embrulha a query).
    expect(String((error as { cause?: unknown })?.cause)).toMatch(/append-only/i);
  });

  it('DELETE em journals publicado é rejeitado, mesmo pela role dona das tabelas', async () => {
    const [journal] = await ownerDb.select().from(schema.journals).limit(1);
    expect(journal).toBeDefined();

    let error: unknown;
    try {
      await ownerDb.delete(schema.journals).where(eq(schema.journals.id, journal?.id ?? ''));
    } catch (caught) {
      error = caught;
    }
    expect(String((error as { cause?: unknown })?.cause)).toMatch(/append-only/i);
  });
});
