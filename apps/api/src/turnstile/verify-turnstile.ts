import { readTurnstileSettings } from './turnstile-settings.repo.js';

const CHALLENGED_PATHS = new Set(['/api/auth/sign-in/email', '/api/auth/sign-up/email']);

export function requiresTurnstileCheck(pathname: string): boolean {
  return CHALLENGED_PATHS.has(pathname);
}

/**
 * Cache curto só pra não bater no banco em toda tentativa de login/cadastro
 * — ligar/desligar pelo admin demora no máximo esse tanto pra valer em
 * produção, não é config estática de deploy.
 */
const CACHE_MS = 10_000;
let cached: { value: Awaited<ReturnType<typeof readTurnstileSettings>>; expiresAt: number } | null =
  null;

async function getCachedSettings() {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await readTurnstileSettings();
  cached = { value, expiresAt: Date.now() + CACHE_MS };
  return value;
}

/** Chamado por turnstile-settings.service.ts depois de um PATCH bem-sucedido
 * — sem isto, ligar/desligar levaria até `CACHE_MS` pra valer de verdade. */
export function invalidateTurnstileSettingsCache() {
  cached = null;
}

export type TurnstileCheckResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'turnstile_misconfigured'
        | 'missing_token'
        | 'invalid_token'
        | 'verification_unavailable';
    };

/**
 * `{ ok: true }` sempre que o recurso está desativado (padrão de fábrica,
 * seção do plano sobre Turnstile) — nunca bloqueia ninguém por engano
 * enquanto o admin não tiver configurado uma site key/secret de verdade.
 * Quando ativado, exige o header `x-turnstile-token` e valida contra a API
 * do Cloudflare com `TURNSTILE_SECRET_KEY` (variável de ambiente, nunca
 * banco — ver packages/db/src/schema/settings.ts pro porquê).
 */
export async function verifyTurnstileForRequest(
  pathname: string,
  headers: Record<string, string | string[] | undefined>,
  remoteIp: string,
): Promise<TurnstileCheckResult> {
  if (!requiresTurnstileCheck(pathname)) return { ok: true };

  const settings = await getCachedSettings();
  if (!settings.enabled) return { ok: true };

  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  if (!secretKey) {
    // Admin ativou no dashboard, mas ninguém configurou o secret no deploy
    // ainda — falha fechado (nega) em vez de fingir que passou: uma
    // proteção "ativada" que não verifica nada é pior que desativada.
    return { ok: false, reason: 'turnstile_misconfigured' };
  }

  const header = headers['x-turnstile-token'];
  const token = Array.isArray(header) ? header[0] : header;
  if (!token) return { ok: false, reason: 'missing_token' };

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: secretKey, response: token, remoteip: remoteIp }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await response.json()) as { success: boolean };
    return result.success ? { ok: true } : { ok: false, reason: 'invalid_token' };
  } catch {
    // Falha de rede/timeout chamando o Cloudflare — fecha (nega), não abre:
    // "o desafio não respondeu" não deve virar bypass silencioso.
    return { ok: false, reason: 'verification_unavailable' };
  }
}
