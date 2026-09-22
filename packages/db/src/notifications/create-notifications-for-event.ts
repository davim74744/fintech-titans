import { notificationRuleFor } from '@fintech-titans/domain';
import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client.js';
import { enqueueOutboxEvent } from '../events/enqueue-outbox-event.js';
import {
  memberships,
  notificationDeliveries,
  notificationRecipients,
  notifications,
  type outboxEvents,
} from '../schema/index.js';

/**
 * Materializa uma notificação a partir de um evento de outbox já confirmado
 * (T19, seção 6: "worker consome o outbox já confirmado, calcula
 * destinatários autorizados e persiste"). Chamado de dentro do `deliver()`
 * de apps/worker, numa transação própria (o `db` recebido aqui NÃO precisa
 * já estar em `withRequestContext` — quem chama é responsável por isso,
 * mesmo padrão de `postJournal`).
 *
 * Idempotência: `notifications.event_id` é único — reentrega do mesmo evento
 * de outbox (retry do processor) faz `ON CONFLICT DO NOTHING` e para aí, sem
 * duplicar destinatário nem entrega. Mesma filosofia de "repetição é no-op
 * auditável" do inbox (T09).
 */
export async function createNotificationsForEvent(
  db: Database,
  event: typeof outboxEvents.$inferSelect,
): Promise<{ id: string } | null> {
  const rule = notificationRuleFor(event.eventType);
  if (!rule) return null;

  const [notification] = await db
    .insert(notifications)
    .values({
      organizationId: event.organizationId,
      eventId: event.id,
      category: rule.category,
      title: rule.title(event.payload as Record<string, unknown>),
      body: event.payload,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
    })
    .onConflictDoNothing({ target: notifications.eventId })
    .returning();
  if (!notification) return null; // já processado antes (retry idempotente)

  const recipients = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.organizationId, event.organizationId),
        inArray(memberships.role, rule.roles),
      ),
    );
  if (recipients.length === 0) return notification;

  await db
    .insert(notificationRecipients)
    .values(recipients.map((r) => ({ notificationId: notification.id, recipientId: r.userId })));

  // Canal in-app é síncrono com a própria criação — não existe "pendente"
  // pra ele. E-mail fica de fora até haver RESEND_API_KEY configurada (ver
  // docs/adr/009-notifications.md); nenhuma linha 'email' fantasma aqui.
  await db.insert(notificationDeliveries).values(
    recipients.map((r) => ({
      notificationId: notification.id,
      recipientId: r.userId,
      channel: 'in_app' as const,
      status: 'sent' as const,
      sentAt: new Date(),
    })),
  );

  // Reusa o próprio mecanismo de outbox pra avisar o SSE (T09A já sabe
  // publicar `notification.created`/`updated` — packages/contracts/src/realtime.ts).
  await enqueueOutboxEvent(db, {
    organizationId: event.organizationId,
    eventType: 'notification.created',
    resourceType: 'notification',
    resourceId: notification.id,
    payload: { notificationId: notification.id, category: rule.category },
  });

  return notification;
}
