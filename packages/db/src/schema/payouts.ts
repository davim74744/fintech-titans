import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { organizations } from './identity.js';
import { journals, ledgerAccounts } from './ledger.js';
import { currentTenantId, isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Reserva de saque e idempotência (T08, seções 8/10.3). Entidades auxiliares
 * da seção 11: `idempotency_keys`, `payout_intents`, `fund_holds`,
 * `beneficiaries`. Sem envio PIX-out (T08, "Limites") — `payout_intents`
 * fica em `reserved` ou `cancelled`, nunca `completed`/`failed`, que só
 * fazem sentido depois de uma tentativa real contra o parceiro (T10+).
 */

export const beneficiaryStatusEnum = pgEnum('beneficiary_status', ['active', 'blocked']);
export const idempotencyStatusEnum = pgEnum('idempotency_status', ['completed']);
export const payoutIntentStatusEnum = pgEnum('payout_intent_status', ['reserved', 'cancelled']);
export const fundHoldStatusEnum = pgEnum('fund_hold_status', ['active', 'released']);

export const beneficiaries = pgTable(
  'beneficiaries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    pixKey: text('pix_key').notNull(),
    status: beneficiaryStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('beneficiaries_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * Uma linha só é persistida DEPOIS que a operação protegida termina com
 * sucesso (ver apps/api/src/idempotency/idempotency.service.ts) — se a
 * operação falhar, a transação inteira volta atrás, inclusive esta linha,
 * e o cliente pode tentar de novo com a mesma chave sem obstrução. Por
 * isso `idempotency_status` só tem o valor `completed`: não existe linha
 * "pending" ou "failed" persistida, então nunca um estado a mais pra
 * checar.
 */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: idempotencyStatusEnum('status').notNull().default('completed'),
    resultBody: jsonb('result_body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('idempotency_keys_scope_org_key_unique').on(t.scope, t.organizationId, t.key),
    pgPolicy('idempotency_keys_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

export const payoutIntents = pgTable(
  'payout_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    beneficiaryId: uuid('beneficiary_id')
      .notNull()
      .references(() => beneficiaries.id),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    status: payoutIntentStatusEnum('status').notNull().default('reserved'),
    reservationJournalId: uuid('reservation_journal_id')
      .notNull()
      .references(() => journals.id),
    cancellationJournalId: uuid('cancellation_journal_id').references(() => journals.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (t) => [
    pgPolicy('payout_intents_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * `account_id` é a conta "reservada" do ledger (não a "disponível") — o
 * bloqueio em si já é representado pelo journal de reserva (seção 10.2);
 * esta tabela é o registro operacional consultável/liberável por
 * referência (`payout_intent_id`), não uma segunda fonte de saldo.
 */
export const fundHolds = pgTable(
  'fund_holds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    payoutIntentId: uuid('payout_intent_id')
      .notNull()
      .references(() => payoutIntents.id),
    status: fundHoldStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
  },
  (t) => [
    pgPolicy('fund_holds_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

export const payoutIntentsRelations = relations(payoutIntents, ({ one, many }) => ({
  beneficiary: one(beneficiaries, {
    fields: [payoutIntents.beneficiaryId],
    references: [beneficiaries.id],
  }),
  reservationJournal: one(journals, {
    fields: [payoutIntents.reservationJournalId],
    references: [journals.id],
  }),
  holds: many(fundHolds),
}));

export const fundHoldsRelations = relations(fundHolds, ({ one }) => ({
  payoutIntent: one(payoutIntents, {
    fields: [fundHolds.payoutIntentId],
    references: [payoutIntents.id],
  }),
  account: one(ledgerAccounts, { fields: [fundHolds.accountId], references: [ledgerAccounts.id] }),
}));
