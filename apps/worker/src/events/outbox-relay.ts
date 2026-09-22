import { type Database, schema, withRequestContext } from '@fintech-titans/db';
import type { Queue } from 'bullmq';
import { and, eq, lte } from 'drizzle-orm';

const BATCH_SIZE = 50;

/**
 * Relay do padrão outbox transacional (T09, seção 10.4): lê `outbox_events`
 * pendentes e prontos (`next_attempt_at <= now()`) e enfileira no BullMQ —
 * processo TOTALMENTE separado de quem gravou o evento originalmente (ver
 * `packages/db/src/events/enqueue-outbox-event.ts`). É essa separação que
 * elimina a janela "commitou mas não enfileirou": não existe "enfileirar
 * logo após o commit" pra cair no meio — o relay só descobre o evento
 * relendo o Postgres, quando rodar de novo.
 *
 * `jobId: event.id` faz o BullMQ ignorar um `add` repetido pro MESMO evento
 * (idempotente) — se o relay rodar de novo antes do processor mudar o
 * status pra fora de `pending`, não duplica o job.
 */
export async function relayPendingOutboxEvents(db: Database, queue: Queue): Promise<number> {
  const pending = await withRequestContext(
    db,
    { userId: 'outbox-relay', platformStaff: true },
    (tx) =>
      tx
        .select({ id: schema.outboxEvents.id })
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.status, 'pending'),
            lte(schema.outboxEvents.nextAttemptAt, new Date()),
          ),
        )
        .limit(BATCH_SIZE),
  );

  for (const event of pending) {
    await queue.add('deliver', { outboxEventId: event.id }, { jobId: event.id });
  }

  return pending.length;
}
