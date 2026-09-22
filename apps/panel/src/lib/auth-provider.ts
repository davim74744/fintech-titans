import type { AuthProvider } from '@refinedev/core';
import type { QueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from './api.js';
import { fetchAuthContext, meQueryOptions } from './me.js';

/**
 * Mensagem genérica pra qualquer falha de login (senha errada, e-mail
 * inexistente, erro 500, rede fora) — seção 5.4 do plano: "sem usuário
 * enumerável". Expor o motivo real (ex: "usuário não encontrado" vs "senha
 * incorreta") permite enumerar contas existentes; um erro 500 cru também
 * vaza detalhe de implementação sem necessidade.
 */
const GENERIC_LOGIN_ERROR = 'E-mail ou senha incorretos.';

/**
 * Códigos que register-auth-routes.ts/verify-turnstile.ts (apps/api) devolvem
 * quando o Turnstile está ativado e bloqueia a tentativa — "E-mail ou senha
 * incorretos" seria enganoso aqui (o problema não é a credencial).
 */
const TURNSTILE_ERROR_CODES = new Set([
  'turnstile_misconfigured',
  'missing_token',
  'invalid_token',
  'verification_unavailable',
]);
const TURNSTILE_ERROR_MESSAGE =
  'Não foi possível confirmar a verificação de segurança. Atualize a página e tente de novo.';

function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code && TURNSTILE_ERROR_CODES.has(error.code)) {
    return TURNSTILE_ERROR_MESSAGE;
  }
  return GENERIC_LOGIN_ERROR;
}

/**
 * Login/sessão são do Better Auth (T04), não deste provider — ele só chama
 * as rotas `/api/auth/*` e trata o resultado no vocabulário do Refine
 * (seção 5.3 do plano: "cliente Better Auth"). `queryClient` é compartilhado
 * com o resto do app: um único cache de `/me`.
 *
 * Não faz `window.location.assign` aqui — quem navega é o `onSuccess` do
 * `useLogin` em LoginPage.tsx, com um pequeno atraso proposital pra dar
 * tempo do ícone de "certo" aparecer antes da tela sumir (pedido do
 * usuário). Continua sendo navegação completa (não o `redirectTo` do Refine,
 * client-side): o menu do shell (ProtectedLayout) depende de `/me` já
 * resolvido no primeiro render — `invalidateQueries` antes do redirect
 * client-side não garante isso, porque no momento do login não há nenhum
 * `useMe()` montado ainda para essa invalidação disparar um refetch
 * (confirmado manualmente: sem isto, o item "Administração" só aparecia
 * depois de um F5). Um reload completo sempre busca `/me` do zero, sem essa
 * corrida — só que agora um pouco depois, não na hora.
 */
export function createAuthProvider(queryClient: QueryClient): AuthProvider {
  return {
    async login({
      email,
      password,
      turnstileToken,
    }: {
      email: string;
      password: string;
      turnstileToken?: string | null;
    }) {
      try {
        // Corpo real quando o usuário tem MFA (two-factor plugin, ver
        // auth-config.ts): `{ twoFactorRedirect: true, twoFactorMethods }`,
        // SEM sessão nova — o hook do Better Auth já apaga a sessão criada
        // pela credencial e devolve isso com 200 (não é erro HTTP). Sem este
        // check, `success:true` navegaria pro dashboard sem sessão de
        // verdade, e o primeiro GET /api/me devolveria 401.
        const result = await apiFetch<{ twoFactorRedirect?: boolean }>('/api/auth/sign-in/email', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
          headers: turnstileToken ? { 'x-turnstile-token': turnstileToken } : {},
        });
        if (result.twoFactorRedirect) {
          return {
            success: false,
            error: { name: 'two_factor_required', message: 'Verificação em duas etapas.' },
          };
        }
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: { name: 'Erro no login', message: loginErrorMessage(error) },
        };
      }
    },

    async logout() {
      await apiFetch('/api/auth/sign-out', { method: 'POST' }).catch(() => undefined);
      queryClient.removeQueries({ queryKey: meQueryOptions.queryKey });
      return { success: true, redirectTo: '/login' };
    },

    async check() {
      const authContext = await fetchAuthContext(queryClient);
      if (!authContext) return { authenticated: false, redirectTo: '/login' };
      return { authenticated: true };
    },

    async onError(error) {
      if (error instanceof ApiError && error.status === 401) {
        return { logout: true, redirectTo: '/login' };
      }
      return {};
    },

    async getIdentity() {
      try {
        const me = await queryClient.fetchQuery(meQueryOptions);
        return { id: me.user.id, name: me.user.name, email: me.user.email };
      } catch {
        return null;
      }
    },

    async getPermissions() {
      return fetchAuthContext(queryClient);
    },
  };
}
