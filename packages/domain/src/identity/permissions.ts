import type { AuthContext } from './context.js';
import { hasOrgRole, hasPlatformRole, hasStoreAccess } from './context.js';

/**
 * Matriz de permissões por recurso/ação (seção 12 do plano: "matriz por
 * recurso/ação no backend... ocultar botão não autoriza operação"). Cresce
 * por tarefa conforme o recurso é implementado — T04 só cobre identidade,
 * organização, loja e concessão de papel de plataforma. Negar por padrão:
 * uma ação sem checagem explícita abaixo nunca é autorizada implicitamente.
 */

export type OrgAction =
  | { kind: 'org:read'; organizationId: string }
  | { kind: 'org:manage_team'; organizationId: string }
  | { kind: 'store:create'; organizationId: string }
  | { kind: 'store:read'; organizationId: string; storeId: string }
  | { kind: 'payout:read'; organizationId: string }
  | { kind: 'payout:reserve'; organizationId: string; requiresRecentMfa: true }
  | { kind: 'payout:cancel'; organizationId: string; requiresRecentMfa: true };

export type PlatformAction =
  | { kind: 'platform:read' }
  | { kind: 'platform:grant_role'; requiresRecentMfa: true }
  | { kind: 'platform:revoke_role'; requiresRecentMfa: true }
  | { kind: 'platform:manage_security_settings' };

export type Action = OrgAction | PlatformAction;

export function authorize(ctx: AuthContext, action: Action): boolean {
  switch (action.kind) {
    case 'org:read':
      return hasOrgRole(ctx, action.organizationId, ['owner', 'finance', 'developer', 'analyst']);
    case 'org:manage_team':
      return hasOrgRole(ctx, action.organizationId, ['owner']);
    case 'store:create':
      return hasOrgRole(ctx, action.organizationId, ['owner']);
    case 'store:read':
      return hasStoreAccess(ctx, action.organizationId, action.storeId);
    case 'payout:read':
      return hasOrgRole(ctx, action.organizationId, ['owner', 'finance', 'developer', 'analyst']);
    case 'payout:reserve':
    case 'payout:cancel':
      // Ação financeira sensível (seção 12): owner/finance E elevação
      // recente — mesmo padrão de platform:grant_role/revoke_role, mas no
      // escopo da organização, não da plataforma.
      return (
        hasOrgRole(ctx, action.organizationId, ['owner', 'finance']) && ctx.mfaVerifiedRecently
      );
    case 'platform:read':
      return hasPlatformRole(ctx, ['platform_support', 'platform_finance', 'platform_admin']);
    case 'platform:grant_role':
    case 'platform:revoke_role':
      return hasPlatformRole(ctx, ['platform_admin']) && ctx.mfaVerifiedRecently;
    case 'platform:manage_security_settings':
      // Reversível e de baixo raio de impacto (liga/desliga um widget,
      // sempre corrigível na hora) — diferente de grant_role/payout (ações
      // irreversíveis ou financeiras), não exige elevação recente de MFA.
      return hasPlatformRole(ctx, ['platform_admin']);
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
