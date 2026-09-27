import { type Database, schema, withRequestContext } from '@fintech-titans/db';
import type { Queue } from 'bullmq';
import { and, eq, lte } from 'drizzle-orm';

const BATCH_SIZE = 50;

/** Mesmo relay de `outbox-relay.ts`, contra `email_outbox`. */
export async function relayPendingEmailOutbox(db: Database, queue: Queue): Promise<number> {
  const pending = await withRequestContext(
    db,
    { userId: 'email-outbox-relay', platformStaff: true },
    (tx) =>
      tx
        .select({ id: schema.emailOutbox.id })
        .from(schema.emailOutbox)
        .where(
          and(
            eq(schema.emailOutbox.status, 'pending'),
            lte(schema.emailOutbox.nextAttemptAt, new Date()),
          ),
        )
        .limit(BATCH_SIZE),
  );

  for (const email of pending) {
    await queue.add('deliver', { emailOutboxId: email.id }, { jobId: email.id });
  }

  return pending.length;
}
