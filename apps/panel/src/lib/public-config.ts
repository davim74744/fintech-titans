import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api.js';

/**
 * Nomes reais do Cloudflare ("Managed"/"Invisible" — eles também têm um
 * terceiro tipo, "Non-interactive", que não oferecemos aqui). É só um
 * rótulo pra lembrar qual widget o admin criou no Cloudflare — não controla
 * comportamento nenhum na hora de renderizar (ver use-turnstile-widget.ts).
 */
export interface TurnstileConfig {
  enabled: boolean;
  mode: 'managed' | 'invisible' | null;
  siteKey: string | null;
}

/**
 * Espelha GET /api/public-config
 * (apps/api/src/public-config/public-config.controller.ts) — uma chamada só
 * pra todas as configs públicas do site (hoje só Turnstile, cresce por
 * dentro conforme o projeto crescer, não uma rota nova por feature).
 */
export interface PublicConfig {
  turnstile: TurnstileConfig;
}

export const publicConfigQueryOptions = {
  queryKey: ['public-config'] as const,
  queryFn: () => apiFetch<PublicConfig>('/api/public-config'),
  // Rota pública (sem sessão) e configuração muda raramente — cache mais
  // longo que o de `me.ts` é seguro aqui.
  staleTime: 60_000,
};

export function usePublicConfig() {
  return useQuery(publicConfigQueryOptions);
}

/**
 * Seletor sobre o mesmo cache de `usePublicConfig()` — `select` do
 * TanStack Query não dispara uma chamada nova, só recorta o resultado já
 * buscado. Quem só precisa do Turnstile usa este hook e nem sabe que existe
 * um payload maior por trás.
 */
export function useTurnstileConfig() {
  return useQuery({ ...publicConfigQueryOptions, select: (data: PublicConfig) => data.turnstile });
}
