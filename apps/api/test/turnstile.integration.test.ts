import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestClient } from './client.js';
import { startTestDatabase } from './setup.js';

/**
 * Fim a fim contra Postgres real (Testcontainers), igual
 * auth-and-organizations.integration.test.ts — cobre a garantia central do
 * recurso: desativado (padrão de fábrica) não muda nada no login/cadastro
 * de hoje, e a verificação real (liga/desliga, quem pode mexer, falha
 * fechado sem secret configurado, token válido/inválido) funciona de ponta
 * a ponta pelo /api/auth/* de verdade, não só a função isolada.
 */

let container: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let app: NestFastifyApplication;

const TEST_PORT = 34520;
const baseUrl = `http://127.0.0.1:${TEST_PORT}`;
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const originalFetch = global.fetch;
let mockSiteverifyResult: { success: boolean } | null = null;

beforeAll(async () => {
  const [database, redis] = await Promise.all([
    startTestDatabase(),
    new RedisContainer('redis:8-alpine').start(),
  ]);
  container = database.container;
  redisContainer = redis;

  process.env.DATABASE_URL = database.runtimeConnectionUri;
  process.env.AUTH_SECRET = 'integration-test-secret-do-not-use-in-prod-000';
  process.env.APP_ORIGIN = baseUrl;
  process.env.REDIS_URL = redis.getConnectionUrl();
  // Fica sem TURNSTILE_SECRET_KEY de propósito no boot — o teste de
  // "misconfigured" depende disso, e os testes que precisam dele setam e
  // limpam a variável dentro do próprio `it`.
  delete process.env.TURNSTILE_SECRET_KEY;

  // Só intercepta a chamada pro Cloudflare (verify-turnstile.ts) — tudo mais
  // (incluindo as chamadas do próprio TestClient pro servidor de teste, no
  // mesmo processo) passa direto pro fetch real.
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === SITEVERIFY_URL && mockSiteverifyResult) {
      return new Response(JSON.stringify(mockSiteverifyResult), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const { AppModule } = await import('../src/app.module.js');
  const { registerAuthRoutes } = await import('../src/auth/register-auth-routes.js');

  app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    logger: ['error', 'warn'],
  });
  app.setGlobalPrefix('api');
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(helmet);
  await fastify.register(cookie, { secret: process.env.AUTH_SECRET });
  registerAuthRoutes(fastify);

  await app.listen({ port: TEST_PORT, host: '127.0.0.1' });
}, 180_000);

afterAll(async () => {
  global.fetch = originalFetch;
  await app?.close();
  await container?.stop();
  await redisContainer?.stop();
});

afterEach(() => {
  mockSiteverifyResult = null;
});

function client() {
  return new TestClient(baseUrl);
}

async function signUp(email: string, password = 'correct horse battery staple 1') {
  const c = client();
  const signUp = await c.post('/api/auth/sign-up/email', {
    name: email.split('@')[0],
    email,
    password,
    phone: '5511999999999',
  });

  const { schema } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  const { eq } = await import('drizzle-orm');
  // Sign-in exige e-mail verificado (`requireEmailVerification: true`,
  // auth-config.ts) — sem clicar em link nenhum, marcamos isso direto no
  // banco pra simular "usuário já confirmou o e-mail" e conseguir logar
  // (chamadas seguintes com `client` precisam de sessão de verdade, não só
  // do cadastro em si).
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, email));
  await c.post('/api/auth/sign-in/email', { email, password });

  return { client: c, status: signUp.response.status, body: signUp.body };
}

async function makePlatformAdmin(email: string) {
  const { client: c } = await signUp(email, 'admin pw 12345');

  const { schema, withRequestContext } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  const me = await c.get('/api/me');
  const userId = me.body.user.id as string;

  await withRequestContext(db, { userId, platformStaff: true }, (tx) =>
    tx.insert(schema.platformRoleAssignments).values({
      userId,
      role: 'platform_admin',
      grantedBy: userId,
      status: 'active',
    }),
  );
  return c;
}

describe('turnstile-config', () => {
  it('GET /api/public-config é público e devolve o padrão de fábrica (desativado) antes de qualquer configuração', async () => {
    const { response, body } = await client().get('/api/public-config');
    expect(response.status).toBe(200);
    expect(body).toEqual({ turnstile: { enabled: false, mode: null, siteKey: null } });
  });

  it('desativado (padrão): sign-up/sign-in funcionam sem nenhum header de Turnstile', async () => {
    const { status } = await signUp('default-off@example.com');
    expect(status).toBe(200);
  });

  it('PATCH exige platform_admin — usuário comum recebe 403', async () => {
    const { client: user } = await signUp('regular-user@example.com');
    const { response } = await user.patch('/api/turnstile-config', {
      enabled: true,
      mode: 'invisible',
      siteKey: '1x00000000000000000000AA',
    });
    expect(response.status).toBe(403);
  });

  it('admin liga o Turnstile sem TURNSTILE_SECRET_KEY no ambiente: login passa a ser bloqueado (falha fechado)', async () => {
    const admin = await makePlatformAdmin('admin-misconfigured@example.com');
    const patch = await admin.patch('/api/turnstile-config', {
      enabled: true,
      mode: 'invisible',
      siteKey: '1x00000000000000000000AA',
    });
    expect(patch.response.status).toBe(200);

    const attempt = await signUp('blocked-by-misconfig@example.com');
    expect(attempt.status).toBe(403);
    expect(attempt.body.code).toBe('turnstile_misconfigured');

    // Desliga de novo pro resto da suíte não ficar bloqueado.
    await admin.patch('/api/turnstile-config', { enabled: false, mode: null, siteKey: null });
  });

  it('ativado + secret configurado: token ausente ou inválido bloqueia, token válido passa', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'test-secret-key';
    try {
      const admin = await makePlatformAdmin('admin-real@example.com');
      await admin.patch('/api/turnstile-config', {
        enabled: true,
        mode: 'invisible',
        siteKey: '1x00000000000000000000AA',
      });

      const withoutToken = await client().post('/api/auth/sign-up/email', {
        name: 'no-token',
        email: 'no-token@example.com',
        password: 'correct horse battery staple 1',
      });
      expect(withoutToken.response.status).toBe(403);
      expect(withoutToken.body.code).toBe('missing_token');

      mockSiteverifyResult = { success: false };
      const invalidToken = await client().post(
        '/api/auth/sign-up/email',
        {
          name: 'bad-token',
          email: 'bad-token@example.com',
          password: 'correct horse battery staple 1',
        },
        { 'x-turnstile-token': 'fake-token' },
      );
      expect(invalidToken.response.status).toBe(403);
      expect(invalidToken.body.code).toBe('invalid_token');

      mockSiteverifyResult = { success: true };
      const validToken = await client().post(
        '/api/auth/sign-up/email',
        {
          name: 'good-token',
          email: 'good-token@example.com',
          password: 'correct horse battery staple 1',
          phone: '5511999999999',
        },
        { 'x-turnstile-token': 'real-looking-token' },
      );
      expect(validToken.response.status).toBe(200);

      await admin.patch('/api/turnstile-config', { enabled: false, mode: null, siteKey: null });
    } finally {
      delete process.env.TURNSTILE_SECRET_KEY;
    }
  });
});
