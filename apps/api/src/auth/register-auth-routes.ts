import { toNodeHandler } from 'better-auth/node';
import type { FastifyInstance } from 'fastify';
import { verifyTurnstileForRequest } from '../turnstile/verify-turnstile.js';
import { auth } from './auth-config.js';
import { checkLoginLockout, recordLoginOutcome } from './login-lockout.js';
import { isMfaElevated } from './mfa-elevation.js';
import { requiresSecurityElevation } from './verify-passkey-elevation.js';

/**
 * Better Auth expõe um handler Fetch API padrão; `toNodeHandler` adapta para
 * `(IncomingMessage, ServerResponse)`. `reply.hijack()` tira a resposta do
 * ciclo de vida do Fastify para o handler escrever direto em `reply.raw`
 * (seção 12 do plano — sessões/CSRF/origin check ficam por conta do próprio
 * Better Auth aqui, não reimplementados).
 *
 * Achado real (T04, contra Postgres via Testcontainers): o parser de JSON
 * padrão do Fastify já consome o stream do corpo antes do handler cru rodar,
 * então `getRequest()` do better-call (que monta o `Request` Fetch a partir
 * de `request.raw`) via de novo o stream vazio — `body: undefined` em toda
 * chamada com corpo, mesmo em `/sign-in/email` válido. `fastify.register` cria
 * um escopo isolado só para estas rotas, com um content-type parser que
 * devolve o texto bruto em vez de fazer `JSON.parse` — e reanexamos esse
 * texto em `request.raw.body`, que é onde o fallback do better-call procura
 * quando o stream original já não está mais legível.
 */
export function registerAuthRoutes(fastify: FastifyInstance) {
  const handler = toNodeHandler(auth);

  fastify.register(async (instance) => {
    instance.removeContentTypeParser('application/json');
    instance.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (_request, body, done) => {
        done(null, body);
      },
    );

    instance.route({
      method: ['GET', 'POST'],
      url: '/api/auth/*',
      handler: async (request, reply) => {
        // Só em sign-in/sign-up (verify-turnstile.ts); vira no-op quando
        // desativado (padrão) — nada aqui muda o comportamento de hoje
        // enquanto o admin não ligar o Turnstile no dashboard.
        const { pathname } = new URL(request.url, 'http://internal');
        const check = await verifyTurnstileForRequest(pathname, request.headers, request.ip);
        if (!check.ok) {
          reply.code(403).send({ message: 'Verificação de segurança falhou.', code: check.reason });
          return;
        }

        // PK-LOGIN-04 (docs/passkey-login.md): cadastrar/excluir passkey
        // exige reconfirmação recente (POST /api/security/elevate) — não dá
        // pra expressar isso como um guard do Nest porque estas rotas do
        // Better Auth são registradas fora do pipeline dele (ver comentário
        // no topo do arquivo).
        if (requiresSecurityElevation(pathname) && !isMfaElevated(request)) {
          reply.code(403).send({
            message: 'Confirme sua senha para continuar.',
            code: 'security_elevation_required',
          });
          return;
        }

        // Item 8/8 da auditoria de segurança do login: o rate limit do
        // Better Auth (auth-config.ts) é só por IP — um ataque distribuído
        // contra a MESMA conta passa batido. Lockout por e-mail, só no
        // desafio de senha (login-lockout.ts tem o porquê de não cobrir
        // outras rotas). `reply.raw.once('finish', ...)` porque a resposta
        // real vem do handler cru do Better Auth mais abaixo, fora do
        // ciclo de vida normal do Fastify (`reply.hijack()`) — não dá pra
        // simplesmente olhar o retorno aqui.
        if (request.method === 'POST' && pathname === '/api/auth/sign-in/email') {
          let email: string | undefined;
          try {
            const parsed = JSON.parse(request.body as string) as { email?: unknown };
            if (typeof parsed.email === 'string') email = parsed.email;
          } catch {
            // Corpo inválido — deixa o Better Auth recusar normalmente,
            // sem tentar rastrear lockout de um e-mail que nem conseguimos ler.
          }

          if (email) {
            const lockout = await checkLoginLockout(email);
            if (lockout.locked) {
              reply.code(429).send({
                message: 'Muitas tentativas. Tente novamente em alguns minutos.',
                code: 'too_many_attempts',
                retryAfterSeconds: lockout.retryAfterSeconds,
              });
              return;
            }

            const lockedEmail = email;
            reply.raw.once('finish', () => {
              const success = reply.raw.statusCode >= 200 && reply.raw.statusCode < 300;
              void recordLoginOutcome(lockedEmail, success);
            });
          }
        }

        reply.hijack();
        Object.assign(request.raw, { body: request.body });
        await handler(request.raw, reply.raw);
      },
    });
  });
}
