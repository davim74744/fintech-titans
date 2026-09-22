import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { organizations } from './identity.js';
import { currentTenantId, isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Contabilidade em partida dobrada (T07, seção 10). `ledger_accounts`,
 * `journals`, `journal_lines`, `balance_projections` — grupo "Contabilidade"
 * da seção 11. Modelo de contas aqui é o mínimo que o motor precisa
 * (asset/liability/revenue, seção 10.2: "débito aumenta ativo; crédito
 * aumenta passivo"); plano de contas real (conta de parceiro, tarifa,
 * custódia) depende do modelo contratual ainda não fechado — não
 * presumido aqui (ver docs/adr/005-ledger.md).
 *
 * Duas garantias vivem em SQL puro, não no schema Drizzle (migração
 * 0003_ledger_invariants.sql, gerada com `drizzle-kit generate --custom`):
 *   - journals/journal_lines são append-only: trigger BEFORE UPDATE/DELETE
 *     que sempre rejeita, pra QUALQUER role (mesmo a dona das tabelas) —
 *     mais forte que RLS sozinha, que só filtra por tenant.
 *   - balanceamento é checado por constraint trigger DEFERRABLE INITIALLY
 *     DEFERRED em journal_lines: soma de débitos = soma de créditos do
 *     journal inteiro, avaliada só no COMMIT (um CHECK de linha não prova
 *     soma entre linhas — seção 10.2).
 */

export const ledgerAccountKindEnum = pgEnum('ledger_account_kind', [
  'asset',
  'liability',
  'revenue',
]);
export const journalLineDirectionEnum = pgEnum('journal_line_direction', ['debit', 'credit']);

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    kind: ledgerAccountKindEnum('kind').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    currency: text('currency').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('ledger_accounts_org_code_unique').on(t.organizationId, t.code),
    pgPolicy('ledger_accounts_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * `source_event_id` é a chave de idempotência do fato financeiro que gerou
 * este journal (ex.: `payment:<id>:received`) — único por design, nunca dois
 * journals pro mesmo fato (seção 10.2: "IDs únicos por fato impedem
 * contabilização repetida").
 */
export const journals = pgTable(
  'journals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    currency: text('currency').notNull(),
    sourceEventId: text('source_event_id').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('journals_source_event_unique').on(t.sourceEventId),
    pgPolicy('journals_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    journalId: uuid('journal_id')
      .notNull()
      .references(() => journals.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id),
    direction: journalLineDirectionEnum('direction').notNull(),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('journal_lines_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or exists (
        select 1 from journals j
        where j.id = ${t.journalId} and j.organization_id::text = ${currentTenantId}
      )`,
      withCheck: sql`${isPlatformStaff} or exists (
        select 1 from journals j
        where j.id = ${t.journalId} and j.organization_id::text = ${currentTenantId}
      )`,
    }),
  ],
).enableRLS();

/**
 * Cache/saldo corrente por conta, mantido por trigger (não pela aplicação —
 * `app_runtime` só tem política de SELECT aqui; ver migração 0003). Seção
 * 10.2: "saldo exibido é projeção reconstruível do ledger" —
 * `packages/db/src/ledger/recompute-balances.ts` prova que somar
 * `journal_lines` do zero reproduz esta tabela.
 */
export const balanceProjections = pgTable(
  'balance_projections',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => ledgerAccounts.id),
    balanceCents: bigint('balance_cents', { mode: 'bigint' }).notNull(),
    lastJournalId: uuid('last_journal_id').references(() => journals.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('balance_projections_read_tenant_or_staff', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or exists (
        select 1 from ledger_accounts a
        where a.id = ${t.accountId} and a.organization_id::text = ${currentTenantId}
      )`,
    }),
  ],
).enableRLS();

export const ledgerAccountsRelations = relations(ledgerAccounts, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [ledgerAccounts.organizationId],
    references: [organizations.id],
  }),
  lines: many(journalLines),
}));

export const journalsRelations = relations(journals, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [journals.organizationId],
    references: [organizations.id],
  }),
  lines: many(journalLines),
}));

export const journalLinesRelations = relations(journalLines, ({ one }) => ({
  journal: one(journals, { fields: [journalLines.journalId], references: [journals.id] }),
  account: one(ledgerAccounts, {
    fields: [journalLines.accountId],
    references: [ledgerAccounts.id],
  }),
}));
