import { sql } from 'drizzle-orm';
import {
  bigserial,
  index,
  integer,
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
import { currentTenantId, isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Inbox/outbox (T09, seção 10.4): "banco é fonte durável; Redis é mecanismo
 * de execução". Uma linha de outbox é gravada na MESMA transação do fato de
 * negócio que a origina (ex.: `payouts.service.ts` grava o journal de
 * reserva e o evento `payout.reserved` juntos) — quem lê e distribui essas
 * linhas (apps/worker) é um processo totalmente separado, sem nenhuma
 * escrita síncrona logo após o commit. Por isso não existe uma janela
 * "commitou mas não enfileirou": o worker relê o Postgres periodicamente,
 * então mesmo que o processo caia entre o commit e qualquer tentativa de
 * enfileirar, a linha continua lá pra ser pega depois.
 *
 * `status`/`attempts`/`next_attempt_at` são a fonte de verdade do retry —
 * não o mecanismo de retry do BullMQ (ver apps/worker/src/events/processor.ts).
 */

export const outboxStatusEnum = pgEnum('outbox_status', [
  'pending',
  'processing',
  'completed',
  'failed',
]);
export const inboxStatusEnum = pgEnum('inbox_status', ['received', 'processed', 'duplicate']);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * Contador global monotônico (T09A, seção 6.1: "resource_version string
     * monotônica"). Não é o `id` (UUID, sem ordem) — é isto que o SSE manda
     * como `resource_version`, e a base da "revisão" por organização usada
     * na reconciliação (`MAX(sequence) WHERE organization_id = X`): sem
     * tabela de contador separada, uma só fonte de verdade.
     */
    sequence: bigserial('sequence', { mode: 'bigint' }).notNull(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    eventType: text('event_type').notNull(),
    /** Seção 6.1 do plano: contrato mínimo de SSE inclui `resource_type`/`resource_id` como campos próprios, não escondidos dentro de `payload`. */
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    payload: jsonb('payload').notNull(),
    status: outboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('outbox_events_org_sequence_idx').on(t.organizationId, t.sequence),
    pgPolicy('outbox_events_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * `(source, external_id)` único é o dedup (seção 10.4: "Consumidores
 * deduplicam por evento/efeito"; "Repetição é no-op auditável" — a segunda
 * gravação da mesma referência externa vira `status: 'duplicate'`, nunca um
 * erro nem uma segunda linha `received`).
 */
export const inboxEvents = pgTable(
  'inbox_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    payloadHash: text('payload_hash').notNull(),
    payload: jsonb('payload').notNull(),
    status: inboxStatusEnum('status').notNull().default('received'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    unique('inbox_events_source_external_id_unique').on(t.source, t.externalId),
    pgPolicy('inbox_events_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();
