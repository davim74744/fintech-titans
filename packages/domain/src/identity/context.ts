import type { OrgRole, PlatformRole } from './roles.js';

/**
 * Reconstruído no backend a cada requisição a partir do banco (seção 5.3A:
 * "Backend obtém os papéis atuais, valida recurso/tenant e não confia em
 * contexto enviado"). Nunca aceitar este formato vindo do cliente/cookie
 * assinado pelo próprio cliente — só o que o servidor recarregou agora.
 */
export interface OrgMembership {
  organizationId: string;
  role: OrgRole;
}

export interface StoreGrant {
  organizationId: string;
  storeId: string;
}

export interface PlatformAssignment {
  role: PlatformRole;
}

export interface AuthContext {
  userId: string;
  /** true quando a sessão teve reautenticação (MFA) dentro da janela de risco aceita. */
  mfaVerifiedRecently: boolean;
  orgMemberships: OrgMembership[];
  storeGrants: StoreGrant[];
  platformAssignments: PlatformAssignment[];
}

export function hasOrgRole(
  ctx: AuthContext,
  organizationId: string,
  roles: readonly OrgRole[],
): boolean {
  return ctx.orgMemberships.some(
    (m) => m.organizationId === organizationId && roles.includes(m.role),
  );
}

export function hasStoreAccess(ctx: AuthContext, organizationId: string, storeId: string): boolean {
  if (hasOrgRole(ctx, organizationId, ['owner'])) return true;
  return ctx.storeGrants.some((g) => g.organizationId === organizationId && g.storeId === storeId);
}

export function hasPlatformRole(ctx: AuthContext, roles: readonly PlatformRole[]): boolean {
  return ctx.platformAssignments.some((a) => roles.includes(a.role));
}
