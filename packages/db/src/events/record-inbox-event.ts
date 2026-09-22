import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import { inboxEvents } from '../schema/index.js';

/**
 * Registra um evento externo (T09, seção 10.4: "inbox externa guarda
 * referência, autenticidade, hash e payload mínimo... repetição é no-op
 * auditável"). Dedup por `(source, external_id)` via `ON CONFLICT DO
 * NOTHING` — mesmo padrão do `IdempotencyService` (T08): quem perde a
 * corrida de INSERT não trata isso como erro, só lê a linha que já existe
 * e devolve `duplicate: true`, sem gravar uma segunda vez nem lançar.
 */
export async function recordInboxEvent(
  db: Database,
  params: {
    organizationId: string;
    source: string;
    externalId: string;
    payload: Record<string, unknown>;
  },
): Promise<{ event: typeof inboxEvents.$inferSelect; duplicate: boolean }> {
  const payloadHash = createHash('sha256').update(JSON.stringify(params.payload)).digest('hex');

  const [inserted] = await db
    .insert(inboxEvents)
    .values({
      organizationId: params.organizationId,
      source: params.source,
      externalId: params.externalId,
      payloadHash,
      payload: params.payload,
    })
    .onConflictDoNothing({ target: [inboxEvents.source, inboxEvents.externalId] })
    .returning();

  if (inserted) return { event: inserted, duplicate: false };

  const [existing] = await db
    .select()
    .from(inboxEvents)
    .where(
      and(eq(inboxEvents.source, params.source), eq(inboxEvents.externalId, params.externalId)),
    );
  if (!existing) throw new Error('race: conflito de inbox sem linha encontrada');
  return { event: existing, duplicate: true };
}
