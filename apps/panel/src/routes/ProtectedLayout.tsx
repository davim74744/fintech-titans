import { hasPlatformRole } from '@fintech-titans/domain';
import {
  AppShell,
  Button,
  LoadingRegion,
  NavSectionTitle,
  navLinkClassName,
  StatusBadge,
} from '@fintech-titans/ui';
import { useLogout } from '@refinedev/core';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { NotificationBell } from '../components/NotificationBell.js';
import { toAuthContext, useMe } from '../lib/me.js';
import {
  closeRealtimeConnection,
  ensureRealtimeConnection,
  onRealtimeStatusChange,
  type RealtimeStatus,
} from '../lib/realtime.js';

export interface PanelOutletContext {
  me: NonNullable<ReturnType<typeof useMe>['data']>;
  activeOrganizationId: string | undefined;
}

/**
 * Shell autenticado único (seção 5.3A: "um apps/panel, um hostname, um
 * login... /admin/* atende operações da plataforma no mesmo shell"). Sessão
 * vem de GET /api/me a cada carga do layout — nunca de um cookie/local
 * storage que o próprio cliente decida decodificar.
 */
export function ProtectedLayout() {
  const { data: me, isLoading, isError } = useMe();
  const { mutate: logout } = useLogout();
  const location = useLocation();
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');

  const activeOrganizationId = me?.orgMemberships[0]?.organizationId ?? null;
  // /admin/* é o contexto "platform" (T09A, seção 6.1); tudo mais no shell é "store".
  const realtimeContext = location.pathname.startsWith('/admin') ? 'platform' : 'store';

  useEffect(() => onRealtimeStatusChange(setRealtimeStatus), []);

  useEffect(() => {
    if (!me) return;
    ensureRealtimeConnection(realtimeContext, activeOrganizationId);
  }, [me, realtimeContext, activeOrganizationId]);

  useEffect(() => {
    if (!me) closeRealtimeConnection();
  }, [me]);

  if (isLoading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <LoadingRegion label="Carregando sessão…" />
      </div>
    );
  }

  if (isError || !me) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const ctx = toAuthContext(me);
  const canAccessAdmin = hasPlatformRole(ctx, [
    'platform_support',
    'platform_finance',
    'platform_admin',
  ]);

  function onLogout() {
    closeRealtimeConnection();
    logout();
  }

  return (
    <AppShell
      brand="TitansHub"
      headerActions={
        <div className="ttx-user-menu">
          {realtimeStatus === 'degraded' && (
            <StatusBadge tone="warning">Conexão instável</StatusBadge>
          )}
          <NotificationBell organizationId={activeOrganizationId ?? undefined} />
          <span className="ttx-user-menu__name">{me.user.name}</span>
          <Button variant="ghost" onClick={onLogout}>
            Sair
          </Button>
        </div>
      }
      nav={
        <>
          <NavLink to="/dashboard" className={({ isActive }) => navLinkClassName(isActive)}>
            Minha loja
          </NavLink>
          <NavLink to="/transactions" className={({ isActive }) => navLinkClassName(isActive)}>
            Transações
          </NavLink>
          <NavLink to="/wallet" className={({ isActive }) => navLinkClassName(isActive)}>
            Financeiro
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => navLinkClassName(isActive)}>
            Configurações
          </NavLink>
          {canAccessAdmin && (
            <>
              <NavSectionTitle>Plataforma</NavSectionTitle>
              <NavLink to="/admin" className={({ isActive }) => navLinkClassName(isActive)}>
                Administração
              </NavLink>
            </>
          )}
        </>
      }
    >
      <Outlet
        context={
          {
            me,
            activeOrganizationId: activeOrganizationId ?? undefined,
          } satisfies PanelOutletContext
        }
      />
    </AppShell>
  );
}
