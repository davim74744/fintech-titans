import { z } from 'zod';

/**
 * SSE (T09A, seção 6.1). Tipos compartilhados entre `apps/worker` (publica
 * no Redis Pub/Sub), `apps/api` (assina o Pub/Sub e encaminha pro stream) e
 * `apps/panel` (consome via `EventSource`) — por isso vive em
 * `packages/contracts`, não em `packages/db` (nenhum dos três lados que
 * precisa disto tem/deveria ter acesso a banco).
 */

/** Canal único de Redis Pub/Sub — apps/worker publica, cada instância de apps/api assina. */
export const REALTIME_PUBSUB_CHANNEL = 'realtime:events';

export const REALTIME_EVENT_TYPES = [
  'payment.updated',
  'payout.updated',
  'balance.invalidated',
  'notification.created',
  'notification.updated',
  'sync.required',
] as const;
export type RealtimeEventType = (typeof REALTIME_EVENT_TYPES)[number];

/**
 * Mapeia o `event_type` interno do outbox (granular, ex.: `payout.reserved`,
 * `payout.cancelled`) pro tipo público mínimo que o navegador recebe (seção
 * 6.1: "Tipos iniciais"). Tipo desconhecido cai em `sync.required` — força
 * uma ressincronização completa por segurança, em vez de arriscar o cliente
 * silenciosamente ignorar algo relevante que ainda não foi mapeado aqui.
 */
export function toPublicEventType(outboxEventType: string): RealtimeEventType {
  if (outboxEventType.startsWith('payout.')) return 'payout.updated';
  if (outboxEventType.startsWith('payment.')) return 'payment.updated';
  if (outboxEventType.startsWith('balance.')) return 'balance.invalidated';
  if (outboxEventType === 'notification.created' || outboxEventType === 'notification.updated') {
    return outboxEventType;
  }
  return 'sync.required';
}

/**
 * Mensagem trocada no Redis Pub/Sub, servidor-a-servidor — nunca vai direto
 * pro navegador. Carrega `organizationId` (autorização) e é reduzida à
 * projeção mínima (`sseEventData`) só depois de já confirmado que a conexão
 * SSE de destino tem acesso àquele tenant.
 */
export interface RealtimePubSubMessage {
  sequence: string;
  organizationId: string;
  outboxEventType: string;
  resourceType: string;
  resourceId: string;
  occurredAt: string;
}

/**
 * Contrato mínimo do campo `data` de um evento SSE (seção 6.1). De
 * propósito SEM o payload de negócio — o cliente recebe só "isto mudou,
 * nesta versão" e decide se/como buscar detalhe via REST; nunca dado
 * sensível de outro tenant vaza por aqui porque nada além de ponteiros sai.
 */
export const sseEventDataSchema = z.object({
  schema_version: z.literal(1),
  resource_type: z.string(),
  resource_id: z.string(),
  resource_version: z.string(),
  occurred_at: z.string(),
});
export type SseEventData = z.infer<typeof sseEventDataSchema>;

export function toSseEventData(message: RealtimePubSubMessage): SseEventData {
  return {
    schema_version: 1,
    resource_type: message.resourceType,
    resource_id: message.resourceId,
    resource_version: message.sequence,
    occurred_at: message.occurredAt,
  };
}
