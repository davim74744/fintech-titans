import { REALTIME_PUBSUB_CHANNEL, type RealtimePubSubMessage } from '@fintech-titans/contracts';
import type { schema } from '@fintech-titans/db';
import type { Redis } from 'ioredis';

/**
 * Publica no Redis Pub/Sub (T09A, seção 6.1: "worker publica avisos em
 * Redis Pub/Sub"). Pub/Sub é at-most-once — se nenhuma instância de
 * apps/api estiver assinando no momento, a mensagem se perde. Isso é
 * aceitável por design: o Postgres (via `sequence`/reconciliação) é quem
 * garante que nada fica pra trás pra sempre, o Pub/Sub só acelera a entrega
 * quando tudo está saudável.
 */
export async function publishRealtimeEvent(
  publisher: Redis,
  event: typeof schema.outboxEvents.$inferSelect,
) {
  const message: RealtimePubSubMessage = {
    sequence: event.sequence.toString(),
    organizationId: event.organizationId,
    outboxEventType: event.eventType,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    occurredAt: event.createdAt.toISOString(),
  };
  await publisher.publish(REALTIME_PUBSUB_CHANNEL, JSON.stringify(message));
}
