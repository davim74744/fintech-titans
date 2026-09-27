import { type Database, schema, withRequestContext } from '@fintech-titans/db';
import { type ConnectionOptions, Worker } from 'bullmq';
import { and, eq } from 'drizzle-orm';

export interface ProcessEmailOutboxOptions {
  db: Database;
  deliver: (
    email: typeof schema.emailOutbox.$inferSelect,
  ) => Promise<{ messageId: string | undefined }>;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

/**
 * Mesmo mecanismo de retry durável de `events/outbox-processor.ts`, contra
 * `email_outbox` em vez de `outbox_events` (tabela separada, ver
 * packages/db/src/schema/email.ts — sem organização/RLS).
 */
export async function processEmailOutboxEvent(
  emailOutboxId: string,
  options: ProcessEmailOutboxOptions,
) {
  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;

  const [email] = await withRequestContext(
    options.db,
    { userId: 'email-outbox-processor', platformStaff: true },
    (tx) =>
      tx
        .update(schema.emailOutbox)
        .set({ status: 'processing' })
        .where(
          and(eq(schema.emailOutbox.id, emailOutboxId), eq(schema.emailOutbox.status, 'pending')),
        )
        .returning(),
  );
  if (!email) return { delivered: false as const, skipped: true as const };

  try {
    const { messageId } = await options.deliver(email);
    await withRequestContext(
      options.db,
      { userId: 'email-outbox-processor', platformStaff: true },
      (tx) =>
        tx
          .update(schema.emailOutbox)
          // MAIL-06: messageId é a chave de correlação com os eventos reais
          // de entrega/bounce/complaint que chegam depois via SNS.
          .set({ status: 'completed', completedAt: new Date(), messageId })
          .where(eq(schema.emailOutbox.id, emailOutboxId)),
    );
    return { delivered: true as const, skipped: false as const };
  } catch (error) {
    const attempts = email.attempts + 1;
    const exhausted = attempts >= maxAttempts;
    const backoff = Math.min(baseDelayMs * 2 ** attempts, maxDelayMs);
    const nextAttemptAt = new Date(Date.now() + backoff + Math.random() * backoff * 0.2);

    await withRequestContext(
      options.db,
      { userId: 'email-outbox-processor', platformStaff: true },
      (tx) =>
        tx
          .update(schema.emailOutbox)
          .set({
            status: exhausted ? 'failed' : 'pending',
            attempts,
            nextAttemptAt: exhausted ? email.nextAttemptAt : nextAttemptAt,
            lastError: error instanceof Error ? error.message : String(error),
          })
          .where(eq(schema.emailOutbox.id, emailOutboxId)),
    );
    return { delivered: false as const, skipped: false as const };
  }
}

export interface EmailOutboxWorkerOptions extends ProcessEmailOutboxOptions {
  connection: ConnectionOptions;
  concurrency?: number;
}

export function createEmailOutboxWorker(options: EmailOutboxWorkerOptions): Worker {
  return new Worker(
    'email-outbox',
    async (job) => {
      await processEmailOutboxEvent(job.data.emailOutboxId as string, options);
    },
    { connection: options.connection, concurrency: options.concurrency ?? 5 },
  );
}
