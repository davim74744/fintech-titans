import { describe, expect, it } from 'vitest';
import { toPublicEventType, toSseEventData } from './realtime.js';

/**
 * `packages/contracts` não tinha nenhum teste — o `vitest run` do pacote
 * falhava com "No test files found" (achado da revisão geral pós-T19: isso
 * derrubava `pnpm test` na raiz mesmo sem nenhuma regressão real, só por
 * faltar arquivo). `toPublicEventType`/`toSseEventData` são as únicas
 * funções com lógica de verdade aqui (o resto é tipo/constante) — o resto do
 * pacote (tipos, `REALTIME_PUBSUB_CHANNEL`) não tem comportamento pra testar.
 */

describe('toPublicEventType', () => {
  it('mapeia prefixos conhecidos pro tipo público mínimo', () => {
    expect(toPublicEventType('payout.reserved')).toBe('payout.updated');
    expect(toPublicEventType('payout.cancelled')).toBe('payout.updated');
    expect(toPublicEventType('payment.settled')).toBe('payment.updated');
    expect(toPublicEventType('balance.invalidated')).toBe('balance.invalidated');
  });

  it('passa notification.created/updated direto, sem reescrever', () => {
    expect(toPublicEventType('notification.created')).toBe('notification.created');
    expect(toPublicEventType('notification.updated')).toBe('notification.updated');
  });

  it('tipo desconhecido cai em sync.required — força ressincronização em vez de arriscar ignorar algo', () => {
    expect(toPublicEventType('some.unmapped.future.event')).toBe('sync.required');
    expect(toPublicEventType('')).toBe('sync.required');
  });
});

describe('toSseEventData', () => {
  it('projeta a mensagem de Pub/Sub no contrato mínimo (schema_version 1, sem payload de negócio)', () => {
    const data = toSseEventData({
      sequence: '42',
      organizationId: 'org_1',
      outboxEventType: 'payout.reserved',
      resourceType: 'payout_intent',
      resourceId: 'payout_1',
      occurredAt: '2026-01-01T00:00:00.000Z',
    });

    expect(data).toEqual({
      schema_version: 1,
      resource_type: 'payout_intent',
      resource_id: 'payout_1',
      resource_version: '42',
      occurred_at: '2026-01-01T00:00:00.000Z',
    });
  });
});
