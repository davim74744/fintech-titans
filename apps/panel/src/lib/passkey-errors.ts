/**
 * Sem import de `better-auth`/`@better-auth/passkey` de propósito — esse
 * pacote (com zod embutido) só é baixado quando alguém realmente clica num
 * botão de passkey (`import('./auth-client.js')` dinâmico em LoginPage.tsx/
 * SettingsPage.tsx). Este arquivo fica pequeno e estático pra não inflar o
 * bundle inicial do login com código que a maioria das visitas nunca usa
 * (orçamento de JS da seção 5.5 do plano).
 */

/** `true` fora de um navegador com suporte a WebAuthn — o botão de passkey some, em vez de quebrar ao clicar. */
export const passkeySupported =
  typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';

/**
 * Mensagem ÚNICA pro login por passkey, de propósito (LoginPage.tsx) — não
 * diferenciar "credencial desconhecida" de "verificação falhou" de
 * "expirou" pro usuário final, mesmo raciocínio do `GENERIC_LOGIN_ERROR` do
 * login por senha (auth-provider.ts, "sem usuário enumerável" — seção 5.4
 * do plano): mensagens diferentes por motivo dariam pista sobre quais
 * credenciais/contas existem pra quem está tentando logar. A diferenciação
 * por código (`passkeyErrorMessage` abaixo) continua só pras telas de
 * gerenciamento (SettingsPage.tsx), onde quem gerencia já é dono
 * autenticado da própria conta — não há o que enumerar.
 */
export const GENERIC_PASSKEY_LOGIN_ERROR = 'Não foi possível entrar com essa chave de acesso.';

/**
 * `error` do `authClient.*` é uma union onde só ALGUMAS variantes têm `code`
 * (falha genérica de rede não tem) — por isso extrai com um type guard em
 * vez de tipar a union inteira aqui, e as duas funções abaixo reaproveitam.
 */
export function passkeyErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** Códigos de `PASSKEY_ERROR_CODES` (pacote `@better-auth/passkey`), não inventados aqui. */
export function passkeyErrorMessage(error: unknown): string {
  const code = passkeyErrorCode(error);
  const message =
    error && typeof error === 'object' && 'message' in error
      ? (error as { message?: unknown }).message
      : undefined;
  switch (code) {
    case 'PASSKEY_NOT_FOUND':
    case 'AUTHENTICATION_FAILED':
      return 'Não foi possível confirmar essa chave de acesso.';
    case 'CHALLENGE_NOT_FOUND':
      return 'A verificação expirou. Tente de novo.';
    case 'PREVIOUSLY_REGISTERED':
      return 'Essa chave já está cadastrada.';
    default:
      return typeof message === 'string' && message
        ? message
        : 'Não foi possível usar a chave de acesso.';
  }
}
