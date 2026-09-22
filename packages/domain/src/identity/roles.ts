/**
 * Papéis de organização e de plataforma são escopos de autorização distintos
 * na mesma identidade/sessão (seção 12 do plano). Ser owner de uma loja não
 * concede papel de plataforma, e vice-versa — nunca combinar os dois enums.
 */

export const ORG_ROLES = ['owner', 'finance', 'developer', 'analyst'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PLATFORM_ROLES = ['platform_support', 'platform_finance', 'platform_admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export function isOrgRole(value: string): value is OrgRole {
  return (ORG_ROLES as readonly string[]).includes(value);
}

export function isPlatformRole(value: string): value is PlatformRole {
  return (PLATFORM_ROLES as readonly string[]).includes(value);
}
