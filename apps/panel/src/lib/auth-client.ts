import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';

/**
 * `createAuthClient(...)` teria um tipo inferido correto, mas `tsc -b`
 * (`declaration: true` em tsconfig.base.json) recusa emitir porque parte
 * desse tipo referencia um caminho interno do zod dentro do pnpm store
 * (`.pnpm/zod@.../node_modules/zod/v4/core`, não importável de fora — erro
 * TS2742, "type annotation is necessary"). Só usamos dois métodos do client
 * de verdade (`signIn.passkey`/`passkey.addPasskey`), então a anotação
 * abaixo descreve só esses dois em vez do client inteiro — os campos de
 * sucesso (`session`/`user`/passkey criada) não são lidos aqui, só o
 * `error`, por isso ficam como `unknown`.
 */
interface WebAuthnErrorResult {
  code?: string | undefined;
  message?: string | undefined;
}
interface PasskeyAuthClient {
  signIn: {
    passkey: () => Promise<{ data: unknown; error: WebAuthnErrorResult | null }>;
  };
  passkey: {
    addPasskey: (opts?: {
      name?: string;
      authenticatorAttachment?: 'platform' | 'cross-platform';
    }) => Promise<{
      data: unknown;
      error: WebAuthnErrorResult | null;
    }>;
  };
}

/**
 * Único uso: a cerimônia WebAuthn de verdade (`navigator.credentials.create`/
 * `.get`) — tudo mais no painel continua em `apiFetch` puro (api.ts),
 * inclusive listar/apagar passkey (CRUD comum, sem binário nenhum).
 *
 * Regra do próprio backend (comentário em apps/api/src/auth/auth-config.ts):
 * "nunca escrever cerimônia WebAuthn própria" — o cliente oficial do
 * better-auth chama `@simplewebauthn/browser` por baixo, que já resolve a
 * codificação base64url/ArrayBuffer certa; reimplementar isso à mão é onde a
 * maioria das integrações de passkey quebra silenciosamente.
 *
 * `baseURL` aponta pro mesmo host/porta da própria página (o Vite já
 * reencaminha `/api` pro Nest em dev, Caddy em produção — mesma lógica de
 * `apiFetch`); `basePath` fica no padrão `/api/auth`, que é onde
 * register-auth-routes.ts (apps/api) monta as rotas do Better Auth.
 *
 * Módulo separado de propósito (não junto de passkey-errors.ts) — este
 * arquivo é sempre `import()` dinâmico nos dois call sites (LoginPage.tsx,
 * SettingsPage.tsx), nunca `import` estático, pra `better-auth`/`zod`/
 * `@simplewebauthn/browser` virarem um chunk à parte, baixado só quando
 * alguém de fato clica num botão de passkey.
 */
export const authClient: PasskeyAuthClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [passkeyClient()],
});
