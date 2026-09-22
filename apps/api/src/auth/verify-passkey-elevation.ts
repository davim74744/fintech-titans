/**
 * PK-LOGIN-04 (docs/passkey-login.md, seção 5): cadastrar ou excluir uma
 * passkey exige reconfirmação explícita recente (senha, ou TOTP se
 * ativo) — não basta a sessão estar de pé, nem só ser "recente" no sentido
 * de idade do cookie (achado real: `freshSessionMiddleware` do próprio
 * plugin só olha `session.createdAt`, o que não distingue um cookie roubado
 * logo após um login legítimo de uma reautenticação de verdade). A prova
 * fica em `POST /api/security/elevate` (security.controller.ts), que seta o
 * MESMO cookie `mfa_elevated` já usado por `/api/platform/elevate` —
 * "recentemente reautenticado" é um conceito só, não um por feature.
 *
 * Listar (`list-user-passkeys`) e renomear (`update-passkey`) NÃO exigem
 * isso — só sessão e posse, por design (seção 5 do documento).
 *
 * `revoke-other-sessions` (item 7/8 da auditoria de segurança do login,
 * PK-LOGIN-07: "revogação de sessões associada a incidente de credencial")
 * entrou no mesmo set — é uma rota crua do Better Auth (endpoint
 * core, sempre registrado) alcançável pelo mesmo passthrough
 * `/api/auth/*`, mesmo raciocínio de reconfirmação: encerrar sessões em
 * outros dispositivos é uma ação sensível o bastante pra não bastar só a
 * sessão estar de pé.
 */
const ELEVATED_PASSKEY_PATHS = new Set([
  '/api/auth/passkey/generate-register-options',
  '/api/auth/passkey/verify-registration',
  '/api/auth/passkey/delete-passkey',
  '/api/auth/revoke-other-sessions',
]);

export function requiresSecurityElevation(pathname: string): boolean {
  return ELEVATED_PASSKEY_PATHS.has(pathname);
}
