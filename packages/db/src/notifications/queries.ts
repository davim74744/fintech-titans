import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { notificationRecipients, notifications } from '../schema/index.js';

export interface NotificationListItem {
  id: string;
  category: (typeof notifications.$inferSelect)['category'];
  title: string;
  body: unknown;
  resourceType: string;
  resourceId: string;
  createdAt: string;
  readAt: string | null;
}

/**
 * Lista as notificações de UM destinatário numa organização (seção 6:
 * "API devolve unread_count e cursor"). `organizationId` sempre vem do
 * contexto de tenant já validado pela rota (`org:read`, mesmo padrão de
 * payouts) — não é RLS sozinho que impede vazar notificação de outra
 * organização, é o filtro explícito abaixo + a política de `notifications`.
 */
export async function listNotificationsForUser(
  db: Database,
  params: { organizationId: string; userId: string; cursor?: string; limit?: number },
): Promise<{ items: NotificationListItem[]; nextCursor: string | null }> {
  const limit = params.limit ?? 20;
  const cursorDate = params.cursor ? new Date(params.cursor) : undefined;

  const rows = await db
    .select({ notification: notifications, recipient: notificationRecipients })
    .from(notificationRecipients)
    .innerJoin(notifications, eq(notificationRecipients.notificationId, notifications.id))
    .where(
      and(
        eq(notificationRecipients.recipientId, params.userId),
        eq(notifications.organizationId, params.organizationId),
        cursorDate ? lt(notifications.createdAt, cursorDate) : undefined,
      ),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map((row) => ({
      id: row.notification.id,
      category: row.notification.category,
      title: row.notification.title,
      body: row.notification.body,
      resourceType: row.notification.resourceType,
      resourceId: row.notification.resourceId,
      createdAt: row.notification.createdAt.toISOString(),
      readAt: row.recipient.readAt?.toISOString() ?? null,
    })),
    nextCursor: hasMore && last ? last.notification.createdAt.toISOString() : null,
  };
}

export async function getUnreadNotificationCount(
  db: Database,
  params: { organizationId: string; userId: string },
): Promise<number> {
  const [row] = await db
    .select({ count: sql<string>`count(*)` })
    .from(notificationRecipients)
    .innerJoin(notifications, eq(notificationRecipients.notificationId, notifications.id))
    .where(
      and(
        eq(notificationRecipients.recipientId, params.userId),
        eq(notifications.organizationId, params.organizationId),
        isNull(notificationRecipients.readAt),
      ),
    );
  return Number(row?.count ?? 0);
}

/** Retorna `null` quando a notificação não existe ou não pertence a este destinatário — "marcar lida exige membership atual" (seção 6). */
export async function markNotificationRead(
  db: Database,
  params: { organizationId: string; userId: string; notificationId: string },
): Promise<{ id: string; readAt: string } | null> {
  // Confirma a organização da URL antes de escrever — só rota, o filtro
  // real de tenant é a política de RLS de `notifications`.
  const [notification] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.id, params.notificationId),
        eq(notifications.organizationId, params.organizationId),
      ),
    );
  if (!notification) return null;

  const [row] = await db
    .update(notificationRecipients)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notificationRecipients.notificationId, params.notificationId),
        eq(notificationRecipients.recipientId, params.userId),
      ),
    )
    .returning();
  if (!row?.readAt) return null;

  return { id: row.id, readAt: row.readAt.toISOString() };
}
