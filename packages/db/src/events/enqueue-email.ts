import type { Database } from '../client.js';
import { emailOutbox } from '../schema/index.js';

/**
 * Grava um e-mail transacional no outbox próprio (schema/email.ts) — mesma
 * ideia de `enqueueOutboxEvent`, mas sem organização/RLS, porque e-mail de
 * verificação acontece antes de o usuário ter uma. Quem entrega de verdade é
 * o processor de apps/worker, processo separado.
 */
export async function enqueueEmail(
  db: Database,
  params: {
    toEmail: string;
    template: string;
    payload: Record<string, unknown>;
  },
) {
  const [email] = await db
    .insert(emailOutbox)
    .values({
      toEmail: params.toEmail,
      template: params.template,
      payload: params.payload,
    })
    .returning();
  if (!email) throw new Error('failed to enqueue email');
  return email;
}
