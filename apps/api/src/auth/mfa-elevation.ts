import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * "MFA adicional em ação sensível é reautenticação na mesma experiência, não
 * segundo painel" (seção 12 do plano). Depois de um TOTP válido em
 * POST /platform/elevate, marcamos a sessão como elevada por uma janela
 * curta com um cookie ASSINADO (não criptografado — não é segredo, só
 * precisa ser à prova de adulteração; assinatura vem do @fastify/cookie,
 * sem criptografia própria). Sem tabela nova: expira sozinho.
 */
const ELEVATION_COOKIE = 'mfa_elevated';
const ELEVATION_WINDOW_MS = 5 * 60 * 1000;

export function setElevatedCookie(reply: FastifyReply): void {
  reply.setCookie(ELEVATION_COOKIE, String(Date.now()), {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    signed: true,
    maxAge: ELEVATION_WINDOW_MS / 1000,
  });
}

export function isMfaElevated(request: FastifyRequest): boolean {
  const raw = request.cookies[ELEVATION_COOKIE];
  if (!raw) return false;

  const unsigned = request.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return false;

  const verifiedAt = Number(unsigned.value);
  if (!Number.isFinite(verifiedAt)) return false;

  return Date.now() - verifiedAt <= ELEVATION_WINDOW_MS;
}
