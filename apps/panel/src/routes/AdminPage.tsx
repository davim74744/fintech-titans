import { hasPlatformRole } from '@fintech-titans/domain';
import {
  Button,
  ErrorState,
  ForbiddenState,
  LoadingRegion,
  PageHeader,
  StatusBadge,
} from '@fintech-titans/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useOutletContext } from 'react-router';
import { ApiError, apiFetch } from '../lib/api.js';
import { toAuthContext } from '../lib/me.js';
import type { PanelOutletContext } from './ProtectedLayout.js';

interface RoleAssignment {
  id: string;
  userId: string;
  role: string;
  status: 'active' | 'revoked';
  grantedBy: string;
  createdAt: string;
  revokedAt: string | null;
}

/**
 * Área administrativa dentro do mesmo painel (seção 5.3A: "visível apenas
 * aos papéis autorizados... no mesmo shell"). Concessão de novo papel fica
 * fora daqui: exigiria busca de usuário por e-mail, endpoint que ainda não
 * existe — não inventamos um só para preencher a tela.
 */
export function AdminPage() {
  const { me } = useOutletContext<PanelOutletContext>();
  const ctx = toAuthContext(me);
  const canRead = hasPlatformRole(ctx, ['platform_support', 'platform_finance', 'platform_admin']);
  const canRevoke = hasPlatformRole(ctx, ['platform_admin']);

  if (!canRead) {
    return (
      <>
        <PageHeader title="Administração" />
        <ForbiddenState description="Sua conta não tem papel de plataforma." />
      </>
    );
  }

  return <RoleAssignmentsList canRevoke={canRevoke} />;
}

function RoleAssignmentsList({ canRevoke }: { canRevoke: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['platform-role-assignments'],
    queryFn: () => apiFetch<RoleAssignment[]>('/api/platform/role-assignments'),
  });
  const [elevatingFor, setElevatingFor] = useState<string | null>(null);

  const revoke = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/platform/role-assignments/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['platform-role-assignments'] }),
  });

  function onRevokeClick(id: string) {
    revoke.mutate(id, {
      onError: (error) => {
        // 403: sem elevação recente — pede TOTP e tenta de novo (mesma experiência, sem segundo painel).
        if (error instanceof ApiError && error.status === 403) setElevatingFor(id);
      },
    });
  }

  return (
    <>
      <PageHeader title="Administração" description="Papéis de plataforma concedidos." />

      {query.isLoading && <LoadingRegion label="Carregando papéis…" />}
      {query.isError && (
        <ErrorState description="Não foi possível carregar os papéis de plataforma." />
      )}

      {query.isSuccess && (
        <div className="ttx-table-wrap">
          <table className="ttx-table">
            <thead>
              <tr>
                <th>Usuário</th>
                <th>Papel</th>
                <th>Status</th>
                <th>Concedido por</th>
                {canRevoke && <th />}
              </tr>
            </thead>
            <tbody>
              {query.data.map((assignment) => (
                <tr key={assignment.id}>
                  <td>{assignment.userId}</td>
                  <td>{assignment.role}</td>
                  <td>
                    <StatusBadge tone={assignment.status === 'active' ? 'success' : 'neutral'}>
                      {assignment.status === 'active' ? 'ativo' : 'revogado'}
                    </StatusBadge>
                  </td>
                  <td>{assignment.grantedBy}</td>
                  {canRevoke && (
                    <td>
                      {assignment.status === 'active' && (
                        <Button
                          variant="ghost"
                          disabled={revoke.isPending}
                          onClick={() => onRevokeClick(assignment.id)}
                        >
                          Revogar
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {elevatingFor && (
        <ElevateModal
          onCancel={() => setElevatingFor(null)}
          onElevated={() => {
            const id = elevatingFor;
            setElevatingFor(null);
            revoke.mutate(id);
          }}
        />
      )}
    </>
  );
}

function ElevateModal({ onElevated, onCancel }: { onElevated: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const elevate = useMutation({
    mutationFn: (code: string) =>
      apiFetch('/api/platform/elevate', { method: 'POST', body: JSON.stringify({ code }) }),
    onSuccess: onElevated,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    elevate.mutate(code);
  }

  return (
    <div className="ttx-modal-backdrop">
      <form className="ttx-card ttx-modal" onSubmit={onSubmit}>
        <h2>Confirme com seu código TOTP</h2>
        <p className="ttx-region-state__description">
          Ação sensível de plataforma exige reautenticação recente.
        </p>
        <div className="ttx-field">
          <label htmlFor="totp-code">Código de 6 dígitos</label>
          <input
            id="totp-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        {elevate.isError && (
          <p role="alert" className="ttx-login__error">
            Código inválido.
          </p>
        )}
        <div className="ttx-modal__actions">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={elevate.isPending}>
            Confirmar
          </Button>
        </div>
      </form>
    </div>
  );
}
