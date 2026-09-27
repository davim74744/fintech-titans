import { randomUUID } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/client.js';
import { withRequestContext } from '../src/context.js';
import { enqueueOutboxEvent } from '../src/events/enqueue-outbox-event.js';
import { createNotificationsForEvent } from '../src/notifications/create-notifications-for-event.js';
import {
  getUnreadNotificationCount,
  listNotificationsForUser,
  markNotificationRead,
} from '../src/notifications/queries.js';
import * as schema from '../src/schema/index.js';
import { startTestDatabase } from './setup.js';

/**
 * T19 fim a fim contra Postgres real (seção 6) — reproduz exatamente o que
 * `apps/worker`'s `deliver()` faz: um evento de outbox já confirmado
 * (`payout.reserved`) vira notificação pra owner/finance, nunca pra
 * developer/analyst (fora da regra de destinatários de
 * packages/domain/src/notifications/index.ts).
 */

let container: StartedPostgreSqlContainer;
let db: ReturnType<typeof createDb>;
let ownerDb: ReturnType<typeof createDb>;

const organizationId = randomUUID();
const ownerId = randomUUID();
const financeId = randomUUID();
const developerId = randomUUID();

async function seedUser(id: string, email: string) {
  await ownerDb.insert(schema.user).values({
    id,
    name: email,
    email,
    phone: '5511999999999',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

beforeAll(async () => {
  const database = await startTestDatabase();
  container = database.container;
  db = createDb(database.runtimeConnectionUri);
  ownerDb = createDb(database.connectionUri);

  await ownerDb
    .insert(schema.organizations)
    .values({ id: organizationId, name: 'Org Notificações' });
  await seedUser(ownerId, 'owner@example.com');
  await seedUser(financeId, 'finance@example.com');
  await seedUser(developerId, 'developer@example.com');
  await ownerDb.insert(schema.memberships).values([
    { organizationId, userId: ownerId, role: 'owner' },
    { organizationId, userId: financeId, role: 'finance' },
    { organizationId, userId: developerId, role: 'developer' },
  ]);
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

describe('createNotificationsForEvent', () => {
  it('cria notificação só para owner/finance (regra de payout.reserved), não para developer', async () => {
    const event = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) =>
        enqueueOutboxEvent(tx, {
          organizationId,
          eventType: 'payout.reserved',
          resourceType: 'payout_intent',
          resourceId: randomUUID(),
          payload: { amountCents: '1000' },
        }),
    );

    const notification = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) => createNotificationsForEvent(tx, event),
    );
    expect(notification).not.toBeNull();

    const recipients = await ownerDb
      .select()
      .from(schema.notificationRecipients)
      .where(eq(schema.notificationRecipients.notificationId, notification?.id ?? ''));
    const recipientIds = recipients.map((r) => r.recipientId).sort();
    expect(recipientIds).toEqual([financeId, ownerId].sort());

    const deliveries = await ownerDb
      .select()
      .from(schema.notificationDeliveries)
      .where(eq(schema.notificationDeliveries.notificationId, notification?.id ?? ''));
    expect(deliveries).toHaveLength(2);
    expect(deliveries.every((d) => d.channel === 'in_app' && d.status === 'sent')).toBe(true);

    const followUpEvents = await ownerDb
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.eventType, 'notification.created'));
    expect(followUpEvents.some((e) => e.resourceId === notification?.id)).toBe(true);
  });

  it('reprocessar o mesmo evento de outbox é idempotente (ON CONFLICT no event_id, sem duplicar)', async () => {
    const event = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) =>
        enqueueOutboxEvent(tx, {
          organizationId,
          eventType: 'payout.cancelled',
          resourceType: 'payout_intent',
          resourceId: randomUUID(),
          payload: {},
        }),
    );

    const first = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) => createNotificationsForEvent(tx, event),
    );
    const second = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) => createNotificationsForEvent(tx, event),
    );
    expect(first).not.toBeNull();
    expect(second).toBeNull();

    const rows = await ownerDb
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.eventId, event.id));
    expect(rows).toHaveLength(1);
  });

  it('evento sem regra de notificação (tipo desconhecido) não cria nada', async () => {
    const event = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) =>
        enqueueOutboxEvent(tx, {
          organizationId,
          eventType: 'payment.settled',
          resourceType: 'payment',
          resourceId: randomUUID(),
          payload: {},
        }),
    );
    const notification = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) => createNotificationsForEvent(tx, event),
    );
    expect(notification).toBeNull();
  });
});

describe('leitura — API-facing queries', () => {
  it('destinatário vê a própria notificação; quem não é destinatário não vê nada (RLS + filtro)', async () => {
    const event = await withRequestContext(
      db,
      { userId: 'worker', organizationId, platformStaff: true },
      (tx) =>
        enqueueOutboxEvent(tx, {
          organizationId,
          eventType: 'payout.reserved',
          resourceType: 'payout_intent',
          resourceId: randomUUID(),
          payload: {},
        }),
    );
    await withRequestContext(db, { userId: 'worker', organizationId, platformStaff: true }, (tx) =>
      createNotificationsForEvent(tx, event),
    );

    const ownerList = await withRequestContext(db, { userId: ownerId, organizationId }, (tx) =>
      listNotificationsForUser(tx, { organizationId, userId: ownerId }),
    );
    expect(ownerList.items.length).toBeGreaterThan(0);
    expect(ownerList.items.every((i) => i.readAt === null)).toBe(true);

    const developerList = await withRequestContext(
      db,
      { userId: developerId, organizationId },
      (tx) => listNotificationsForUser(tx, { organizationId, userId: developerId }),
    );
    expect(developerList.items).toHaveLength(0);
  });

  it('unread_count reflete não lidas; marcar como lida diminui a contagem e é idempotente', async () => {
    const before = await withRequestContext(db, { userId: financeId, organizationId }, (tx) =>
      getUnreadNotificationCount(tx, { organizationId, userId: financeId }),
    );
    expect(before).toBeGreaterThan(0);

    const list = await withRequestContext(db, { userId: financeId, organizationId }, (tx) =>
      listNotificationsForUser(tx, { organizationId, userId: financeId }),
    );
    const target = list.items[0];
    expect(target).toBeDefined();

    const marked = await withRequestContext(db, { userId: financeId, organizationId }, (tx) =>
      markNotificationRead(tx, {
        organizationId,
        userId: financeId,
        notificationId: target?.id ?? '',
      }),
    );
    expect(marked?.readAt).toBeTruthy();

    const after = await withRequestContext(db, { userId: financeId, organizationId }, (tx) =>
      getUnreadNotificationCount(tx, { organizationId, userId: financeId }),
    );
    expect(after).toBe(before - 1);

    // Marcar de novo é no-op seguro (já lida, sem erro) — devolve readAt igual, não regride nada.
    const markedAgain = await withRequestContext(db, { userId: financeId, organizationId }, (tx) =>
      markNotificationRead(tx, {
        organizationId,
        userId: financeId,
        notificationId: target?.id ?? '',
      }),
    );
    expect(markedAgain?.readAt).toBeTruthy();
  });

  it('marcar como lida uma notificação de outro destinatário retorna null (não vaza nem afeta outra pessoa)', async () => {
    const list = await withRequestContext(db, { userId: ownerId, organizationId }, (tx) =>
      listNotificationsForUser(tx, { organizationId, userId: ownerId }),
    );
    const target = list.items[0];
    expect(target).toBeDefined();

    const result = await withRequestContext(db, { userId: developerId, organizationId }, (tx) =>
      markNotificationRead(tx, {
        organizationId,
        userId: developerId,
        notificationId: target?.id ?? '',
      }),
    );
    expect(result).toBeNull();
  });
});
