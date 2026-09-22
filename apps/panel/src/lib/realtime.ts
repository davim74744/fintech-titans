import type { LiveEvent, LiveProvider } from '@refinedev/core';

/**
 * Conexão SSE única do painel (T09A, seção 6.1: "a conexão fica em um
 * provider único; Refine/TanStack Query compartilham o mesmo cache" — e
 * "não executar dois laços de reconexão concorrentes"). Troca de
 * contexto/organização fecha a conexão atual e abre outra; nunca duas ao
 * mesmo tempo. `EventSource` reconecta sozinho nativamente (retry do
 * navegador) — não reimplementamos isso.
 *
 * Vira o `LiveProvider` do Refine (`useList`/`useOne` com `liveMode:'auto'`
 * reagem sozinhos) e também expõe `subscribeToRealtimeEvents` pra código
 * que não passa por um recurso do Refine (ex.: AdminPage, que usa
 * `useQuery` puro).
 */

export type RealtimeStatus = 'connecting' | 'connected' | 'degraded';

interface Subscription {
  callback: (event: LiveEvent) => void;
}

let nextSubscriptionId = 0;
const subscriptions = new Map<number, Subscription>();

let eventSource: EventSource | null = null;
let currentKey: string | null = null;
let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;

const HEARTBEAT_TIMEOUT_MS = 45_000;

let currentStatus: RealtimeStatus = 'connecting';
const statusListeners = new Set<(status: RealtimeStatus) => void>();

function setStatus(status: RealtimeStatus) {
  if (status === currentStatus) return;
  currentStatus = status;
  for (const listener of statusListeners) listener(status);
}

export function onRealtimeStatusChange(listener: (status: RealtimeStatus) => void): () => void {
  statusListeners.add(listener);
  listener(currentStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

function resetHeartbeatTimer() {
  if (heartbeatTimer) clearTimeout(heartbeatTimer);
  heartbeatTimer = setTimeout(() => setStatus('degraded'), HEARTBEAT_TIMEOUT_MS);
}

function broadcast(type: LiveEvent['type']) {
  const event: LiveEvent = { channel: 'realtime', type, payload: {}, date: new Date() };
  for (const subscription of subscriptions.values()) subscription.callback(event);
}

export function ensureRealtimeConnection(
  context: 'store' | 'platform',
  organizationId: string | null,
): void {
  if (context === 'store' && !organizationId) return;
  const key = `${context}:${organizationId ?? ''}`;
  if (key === currentKey) return;
  currentKey = key;

  eventSource?.close();
  setStatus('connecting');

  const query =
    context === 'platform' ? 'context=platform' : `context=store&organizationId=${organizationId}`;
  const source = new EventSource(`/api/internal/events?${query}`);
  eventSource = source;

  source.addEventListener('open', () => {
    setStatus('connected');
    resetHeartbeatTimer();
  });
  source.addEventListener('heartbeat', () => {
    setStatus('connected');
    resetHeartbeatTimer();
  });
  // `sync.required` é o sinal mais forte (T09A, seção 6.1) — trata como
  // "algo mudou, não sei exatamente o quê" e reconsulta tudo que estiver
  // com liveMode ligado. Os tipos mais específicos (`payout.updated` etc.)
  // hoje recebem o mesmo tratamento — não há granularidade suficiente no
  // domínio ainda pra invalidar seletivamente por recurso.
  for (const type of [
    'sync.required',
    'payout.updated',
    'payment.updated',
    'balance.invalidated',
  ]) {
    source.addEventListener(type, () => {
      resetHeartbeatTimer();
      broadcast('*');
    });
  }
  // EventSource reconecta sozinho; só refletimos o status enquanto isso.
  source.onerror = () => setStatus('degraded');
}

export function closeRealtimeConnection(): void {
  eventSource?.close();
  eventSource = null;
  currentKey = null;
  if (heartbeatTimer) clearTimeout(heartbeatTimer);
  setStatus('connecting');
}

/** Pra código que não usa recursos do Refine (ex.: AdminPage, `useQuery` puro). */
export function subscribeToRealtimeEvents(callback: (event: LiveEvent) => void): () => void {
  const id = nextSubscriptionId++;
  subscriptions.set(id, { callback });
  return () => {
    subscriptions.delete(id);
  };
}

export const liveProvider: LiveProvider = {
  subscribe({ callback }) {
    const id = nextSubscriptionId++;
    subscriptions.set(id, { callback });
    return id;
  },
  unsubscribe(subscription) {
    subscriptions.delete(subscription as number);
  },
};
