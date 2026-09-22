import { authorize, hasPlatformRole } from '@fintech-titans/domain';
import type { AccessControlProvider } from '@refinedev/core';
import type { QueryClient } from '@tanstack/react-query';
import { fetchAuthContext } from './me.js';

/**
 * Reaproveita a MESMA `authorize()` pura que gateia o backend
 * (`packages/domain/src/identity/permissions.ts`) para decidir o que
 * mostrar no menu — nunca o contrário. Isto é só UX (seção 5.3A: "ocultar
 * botão não autoriza operação"); toda ação real repete a checagem no
 * servidor, que não confia em nada vindo daqui.
 */
export function createAccessControlProvider(queryClient: QueryClient): AccessControlProvider {
  return {
    async can({ resource, action, params }) {
      const ctx = await fetchAuthContext(queryClient);
      if (!ctx) return { can: false, reason: 'Sem sessão' };

      if (resource === 'admin' && action === 'access') {
        const can = hasPlatformRole(ctx, [
          'platform_support',
          'platform_finance',
          'platform_admin',
        ]);
        return can ? { can: true } : { can: false, reason: 'Sem papel de plataforma' };
      }

      if (resource === 'platform-roles' && (action === 'grant' || action === 'revoke')) {
        const can = authorize(ctx, {
          kind: action === 'grant' ? 'platform:grant_role' : 'platform:revoke_role',
          requiresRecentMfa: true,
        });
        return can
          ? { can: true }
          : { can: false, reason: 'Exige platform_admin e elevação recente (MFA)' };
      }

      if (resource === 'stores' && action === 'create') {
        const organizationId = params?.organizationId as string | undefined;
        if (!organizationId) return { can: false, reason: 'organizationId ausente' };
        const can = authorize(ctx, { kind: 'store:create', organizationId });
        return can ? { can: true } : { can: false, reason: 'Só o owner da organização cria lojas' };
      }

      return { can: false, reason: `Ação não mapeada: ${resource ?? '?'}.${action}` };
    },
    options: {
      buttons: { enableAccessControl: true, hideIfUnauthorized: false },
    },
  };
}
