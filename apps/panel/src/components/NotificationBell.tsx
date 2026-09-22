import { LoadingRegion } from '@fintech-titans/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { subscribeToRealtimeEvents } from '../lib/realtime.js';

interface NotificationItem {
  id: string;
  category: string;
  title: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
  readAt: string | null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Sino de notificações do shell (T19, seção 6: "contador... e histórico").
 * Contagem via SSE (mesmo `liveMode` grosseiro do resto do painel — ADR 008,
 * "Limites": qualquer evento invalida tudo, sem granularidade por recurso
 * ainda) + 30s de polling como fallback só quando a aba está visível (seção
 * 6: "polling só como reserva durante indisponibilidade do stream").
 */
export function NotificationBell({ organizationId }: { organizationId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const unreadQuery = useQuery({
    queryKey: ['notifications-unread-count', organizationId],
    queryFn: () =>
      apiFetch<{ unreadCount: number }>(
        `/api/organizations/${organizationId}/notifications/unread-count`,
      ),
    enabled: !!organizationId,
    refetchInterval: () => (document.hidden ? false : 30_000),
  });

  const listQuery = useQuery({
    queryKey: ['notifications-list', organizationId],
    queryFn: () =>
      apiFetch<{ items: NotificationItem[] }>(`/api/organizations/${organizationId}/notifications`),
    enabled: !!organizationId && open,
  });

  const markRead = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/organizations/${organizationId}/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list', organizationId] });
    },
  });

  useEffect(() => {
    if (!organizationId) return;
    return subscribeToRealtimeEvents(() => {
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list', organizationId] });
    });
  }, [organizationId, queryClient]);

  if (!organizationId) return null;

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="ttx-notif-bell"
        aria-label={unreadCount > 0 ? `Notificações, ${unreadCount} não lidas` : 'Notificações'}
        onClick={() => setOpen((v) => !v)}
      >
        <BellIcon />
        {unreadCount > 0 && (
          <span className="ttx-notif-bell__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <>
          <button
            type="button"
            className="ttx-notif-backdrop"
            aria-label="Fechar notificações"
            onClick={() => setOpen(false)}
          />
          <div className="ttx-card ttx-notif-popover" role="dialog" aria-label="Notificações">
            <div className="ttx-notif-popover__title">Notificações</div>

            {listQuery.isLoading && <LoadingRegion label="Carregando notificações…" />}
            {listQuery.isSuccess && listQuery.data.items.length === 0 && (
              <p
                className="ttx-region-state__description"
                style={{ padding: 'var(--ttx-space-2)' }}
              >
                Nenhuma notificação por aqui ainda.
              </p>
            )}
            {listQuery.isSuccess &&
              listQuery.data.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`ttx-notif-item${item.readAt ? '' : ' ttx-notif-item--unread'}`}
                  onClick={() => {
                    if (!item.readAt) markRead.mutate(item.id);
                  }}
                >
                  <div className="ttx-notif-item__title">
                    {!item.readAt && <span className="ttx-notif-item__dot" />}
                    {item.title}
                  </div>
                  <div className="ttx-notif-item__date">{formatDate(item.createdAt)}</div>
                </button>
              ))}
          </div>
        </>
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M13.73 21a2 2 0 0 1-3.46 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
