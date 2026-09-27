import { integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Outbox de e-mail transacional (verificação de conta por ora; T19 do plano
 * adiciona os demais templates). Mesmo padrão de retry durável do outbox de
 * negócio (`outbox_events`, ver schema/events.ts) — `status`/`attempts`/
 * `next_attempt_at` são a fonte de verdade, não o retry do BullMQ.
 *
 * Tabela separada de `outbox_events` (não reaproveitada) de propósito:
 * aquela é escopada por organização e tem RLS (`organization_id` obrigatório
 * na política) — e-mail de verificação acontece ANTES de o usuário ter
 * qualquer organização. Esta tabela não guarda dado de tenant nenhum (só
 * endereço + template + payload do e-mail em si), então não tem RLS: não
 * existe "organização dona da linha" pra política nenhuma checar.
 */
export const emailOutboxStatusEnum = pgEnum('email_outbox_status', [
  'pending',
  'processing',
  'completed',
  'failed',
]);

export const emailOutbox = pgTable('email_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  toEmail: text('to_email').notNull(),
  template: text('template').notNull(),
  payload: jsonb('payload').notNull(),
  status: emailOutboxStatusEnum('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  lastError: text('last_error'),
  // MAIL-06 (docs/plan.md): o `MessageId` que o SESv2 devolve no aceite do
  // envio — só prova que a API aceitou, não que o e-mail foi entregue
  // (confirmado na doc oficial da AWS). É a ÚNICA chave de correlação com
  // os eventos reais de entrega/bounce/complaint que chegam depois via SNS
  // (o payload de cada evento traz `mail.messageId`, igual a este valor).
  messageId: text('message_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

/**
 * Eventos reais de entrega de e-mail (MAIL-06), publicados pelo SES via SNS
 * (configuration set → tópico SNS → `POST /webhooks/ses-events`). Tabela
 * separada de `email_outbox` de propósito: um envio pode gerar várias
 * notificações ao longo do tempo (ex: `Delivery` minutos depois do aceite,
 * `Complaint` dias depois) — sobrescrever a linha do outbox perderia o
 * histórico. `emailOutboxId` fica nulo quando o `messageId` do evento não
 * bate com nenhuma linha conhecida (nunca descartar o evento por isso — ele
 * ainda pode importar pra auditoria/depuração).
 */
export const emailEventTypeEnum = pgEnum('email_event_type', ['bounce', 'complaint', 'delivery']);

export const emailEvents = pgTable('email_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  emailOutboxId: uuid('email_outbox_id').references(() => emailOutbox.id),
  messageId: text('message_id').notNull(),
  eventType: emailEventTypeEnum('event_type').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
