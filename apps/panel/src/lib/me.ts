import type { AuthContext, OrgRole, PlatformRole } from '@fintech-titans/domain';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { apiFetch } from './api.js';

/** Espelha o corpo de GET /api/me (apps/api/src/identity/me.controller.ts). */
export interface MeResponse {
  user: { id: string; email: string; name: string; twoFactorEnabled: boolean };
  orgMemberships: { organizationId: string; role: OrgRole }[];
  storeGrants: { organizationId: string; storeId: string }[];
  platformAssignments: { role: PlatformRole }[];
  mfaVerifiedRecently: boolean;
}

export const meQueryOptions = {
  queryKey: ['me'] as const,
  queryFn: () => apiFetch<MeResponse>('/api/me'),
  retry: false,
  staleTime: 30_000,
};

export function toAuthContext(me: MeResponse): AuthContext {
  return {
    userId: me.user.id,
    mfaVerifiedRecently: me.mfaVerifiedRecently,
    orgMemberships: me.orgMemberships,
    storeGrants: me.storeGrants,
    platformAssignments: me.platformAssignments,
  };
}

/**
 * Usado por auth/access-control providers, que vivem fora da árvore React
 * (sem hooks) — reaproveitam o cache do mesmo QueryClient do app em vez de
 * bater na API de novo a cada checagem de permissão.
 */
export async function fetchAuthContext(queryClient: QueryClient): Promise<AuthContext | null> {
  try {
    const me = await queryClient.fetchQuery(meQueryOptions);
    return toAuthContext(me);
  } catch {
    return null;
  }
}

/** Hook de componente — mesma query/cache que os providers usam por fora da árvore React. */
export function useMe() {
  return useQuery(meQueryOptions);
}
