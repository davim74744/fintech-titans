import type { Database } from '../client.js';
import { outboxEvents } from '../schema/index.js';

/**
 * Grava um evento de outbox (T09, seção 10.4) — sempre dentro da MESMA
 * transação do fato de negócio que o origina (mesmo padrão de
 * `postJournal`: quem chama já está dentro de `withRequestContext`). Nada
 * de fila/Redis aqui: só o Postgres, que é a fonte durável. Quem lê essa
 * linha e distribui de verdade é o relay de apps/worker, num processo
 * totalmente separado.
 */
export async function enqueueOutboxEvent(
  db: Database,
  params: {
    organizationId: string;
    eventType: string;
    resourceType: string;
    resourceId: string;
    payload: Record<string, unknown>;
  },
) {
  const [event] = await db
    .insert(outboxEvents)
    .values({
      organizationId: params.organizationId,
      eventType: params.eventType,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      payload: params.payload,
    })
    .returning();
  if (!event) throw new Error('failed to enqueue outbox event');
  return event;
}
