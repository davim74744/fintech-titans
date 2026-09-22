import { relations, sql } from 'drizzle-orm';
import {
  boolean,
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
import { user } from './auth.js';
import { outboxEvents } from './events.js';
import { organizations } from './identity.js';
import { currentTenantId, currentUserId, isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Central de notificações (T19, seção 6). `notifications` é o fato; quem
 * recebe é `notification_recipients` (leitura por destinatário, não flag no
 * evento — seção 6: "Leitura é por destinatário, não flag no evento").
 * `notification_deliveries` rastreia POR CANAL (hoje só `in_app`; `email`
 * fica com a tabela pronta mas sem linha nenhuma até haver uma chave da
 * Resend configurada — ver docs/adr/009-notifications.md).
 */

export const notificationCategoryEnum = pgEnum('notification_category', [
  'sale',
  'payout',
  'security',
  'partner_outage',
  'divergence',
  'export_ready',
]);
export const notificationChannelEnum = pgEnum('notification_channel', ['in_app', 'email']);
export const notificationDeliveryStatusEnum = pgEnum('notification_delivery_status', [
  'sent',
  'pending',
  'failed',
  'suppressed',
]);

/**
 * `event_id` único (seção 6: "IDs distintos do evento financeiro
 * original") referencia o `outbox_events.id` que originou esta notificação
 * — e é a chave de idempotência: reprocessar o mesmo evento (retry do
 * worker) faz `ON CONFLICT (event_id) DO NOTHING`, nunca duplica.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    eventId: uuid('event_id')
      .notNull()
      .references(() => outboxEvents.id),
    category: notificationCategoryEnum('category').notNull(),
    title: text('title').notNull(),
    body: jsonb('body').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('notifications_event_id_unique').on(t.eventId),
    pgPolicy('notifications_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

export const notificationRecipients = pgTable(
  'notification_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => user.id),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('notification_recipients_notification_recipient_unique').on(
      t.notificationId,
      t.recipientId,
    ),
    // Self-scope (o destinatário lê/marca as próprias notificações, sem
    // precisar de contexto de tenant) OU staff — igual a memberships (T04).
    pgPolicy('notification_recipients_self_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.recipientId} = ${currentUserId}`,
      withCheck: sql`${isPlatformStaff} or ${t.recipientId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    category: notificationCategoryEnum('category').notNull(),
    inAppEnabled: boolean('in_app_enabled').notNull().default(true),
    emailEnabled: boolean('email_enabled').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('notification_preferences_user_org_category_unique').on(
      t.userId,
      t.organizationId,
      t.category,
    ),
    pgPolicy('notification_preferences_self_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => user.id),
    channel: notificationChannelEnum('channel').notNull(),
    templateVersion: integer('template_version').notNull().default(1),
    status: notificationDeliveryStatusEnum('status').notNull().default('pending'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('notification_deliveries_dedup_unique').on(
      t.notificationId,
      t.recipientId,
      t.channel,
      t.templateVersion,
    ),
    pgPolicy('notification_deliveries_self_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.recipientId} = ${currentUserId}`,
      withCheck: sql`${isPlatformStaff} or ${t.recipientId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const notificationsRelations = relations(notifications, ({ many }) => ({
  recipients: many(notificationRecipients),
  deliveries: many(notificationDeliveries),
}));

export const notificationRecipientsRelations = relations(notificationRecipients, ({ one }) => ({
  notification: one(notifications, {
    fields: [notificationRecipients.notificationId],
    references: [notifications.id],
  }),
}));
