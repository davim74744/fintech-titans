import { type Database, schema, withRequestContext } from '@fintech-titans/db';
import { type ConnectionOptions, Worker } from 'bullmq';
import { and, eq } from 'drizzle-orm';

export interface ProcessOutboxEventOptions {
  db: Database;
  deliver: (event: typeof schema.outboxEvents.$inferSelect) => Promise<void>;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

/**
 * Núcleo do processamento de UM evento de outbox (T09, seção 10.4) —
 * separado de `createOutboxWorker` pra ser chamável direto em teste
 * (simular reentrega manualmente, sem precisar orquestrar timing real do
 * BullMQ). O Postgres é a fonte de verdade do retry
 * (`status`/`attempts`/`next_attempt_at`), não o mecanismo de retry do
 * próprio BullMQ: em falha de negócio, este código NUNCA relança — só
 * registra o novo estado (pendente de novo com backoff, ou `failed`/DLQ se
 * esgotou as tentativas). Quem decide reentregar é o relay, no próximo
 * poll, não o BullMQ.
 */
export async function processOutboxEvent(
  outboxEventId: string,
  options: ProcessOutboxEventOptions,
) {
  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;

  // Reivindica o evento só se ainda estiver `pending` — se outra entrega já
  // pegou (ou já terminou) este mesmo evento, `event` vem vazio: reentrega
  // é no-op auditável, sem rodar `deliver` de novo.
  const [event] = await withRequestContext(
    options.db,
    { userId: 'outbox-processor', platformStaff: true },
    (tx) =>
      tx
        .update(schema.outboxEvents)
        .set({ status: 'processing' })
        .where(
          and(eq(schema.outboxEvents.id, outboxEventId), eq(schema.outboxEvents.status, 'pending')),
        )
        .returning(),
  );
  if (!event) return { delivered: false as const, skipped: true as const };

  try {
    await options.deliver(event);
    await withRequestContext(
      options.db,
      { userId: 'outbox-processor', platformStaff: true },
      (tx) =>
        tx
          .update(schema.outboxEvents)
          .set({ status: 'completed', completedAt: new Date() })
          .where(eq(schema.outboxEvents.id, outboxEventId)),
    );
    return { delivered: true as const, skipped: false as const };
  } catch (error) {
    const attempts = event.attempts + 1;
    const exhausted = attempts >= maxAttempts;
    const backoff = Math.min(baseDelayMs * 2 ** attempts, maxDelayMs);
    const nextAttemptAt = new Date(Date.now() + backoff + Math.random() * backoff * 0.2);

    await withRequestContext(
      options.db,
      { userId: 'outbox-processor', platformStaff: true },
      (tx) =>
        tx
          .update(schema.outboxEvents)
          .set({
            status: exhausted ? 'failed' : 'pending',
            attempts,
            nextAttemptAt: exhausted ? event.nextAttemptAt : nextAttemptAt,
            lastError: error instanceof Error ? error.message : String(error),
          })
          .where(eq(schema.outboxEvents.id, outboxEventId)),
    );
    return { delivered: false as const, skipped: false as const };
  }
}

export interface OutboxProcessorOptions extends ProcessOutboxEventOptions {
  connection: ConnectionOptions;
  concurrency?: number;
}

export function createOutboxWorker(options: OutboxProcessorOptions): Worker {
  return new Worker(
    'outbox',
    async (job) => {
      await processOutboxEvent(job.data.outboxEventId as string, options);
    },
    { connection: options.connection, concurrency: options.concurrency ?? 5 },
  );
}
