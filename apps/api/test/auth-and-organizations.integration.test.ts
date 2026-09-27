import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestClient } from './client.js';
import { startTestDatabase } from './setup.js';
import { secretFromTotpUri, totpFromSecret } from './totp.js';

/**
 * T04 fim a fim contra Postgres real (Testcontainers) — sem mocks de banco.
 * Cobre a validação exigida pela tarefa: login/logout/revogação, MFA,
 * autorização por objeto (isolamento entre organizações). "Recuperação"
 * (reset de senha) fica para um teste dedicado depois que o fluxo de e-mail
 * existir (T19) — hoje o Better Auth exige um sender configurado.
 */

let container: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let app: NestFastifyApplication;

// Porta fixa (não 0/aleatória): o Better Auth valida Origin contra
// trustedOrigins, que precisa ser conhecido ANTES do app subir — não dá pra
// descobrir a porta só depois do bind e voltar a configurar.
const TEST_PORT = 34519;
const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

beforeAll(async () => {
  const [database, redis] = await Promise.all([
    startTestDatabase(),
    new RedisContainer('redis:8-alpine').start(),
  ]);
  container = database.container;
  redisContainer = redis;

  // A app roda com a role `app_runtime` (sujeita a RLS) — `connectionUri`
  // (dono das tabelas) só é usada internamente por startTestDatabase para
  // migrar e fazer o bootstrap da outra role, nunca pela aplicação em si.
  process.env.DATABASE_URL = database.runtimeConnectionUri;
  process.env.AUTH_SECRET = 'integration-test-secret-do-not-use-in-prod-000';
  process.env.APP_ORIGIN = baseUrl;
  // AppModule inclui RealtimeModule (T09A) — RealtimeSubscriberService exige
  // REDIS_URL pra subir, mesmo em testes que não exercitam SSE.
  process.env.REDIS_URL = redis.getConnectionUrl();

  const { AppModule } = await import('../src/app.module.js');
  const { registerAuthRoutes } = await import('../src/auth/register-auth-routes.js');

  app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    logger: ['error', 'warn'],
  });
  // Espelha main.ts: mesmo prefixo que Caddy/Vite encaminham em produção/dev.
  app.setGlobalPrefix('api');
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(helmet);
  await fastify.register(cookie, { secret: process.env.AUTH_SECRET });
  registerAuthRoutes(fastify);

  await app.listen({ port: TEST_PORT, host: '127.0.0.1' });
}, 180_000);

afterAll(async () => {
  await app?.close();
  await container?.stop();
  await redisContainer?.stop();
});

function client() {
  return new TestClient(baseUrl);
}

// Sign-in exige e-mail verificado (`requireEmailVerification: true`,
// auth-config.ts) — sem clicar em link nenhum, o jeito mais direto de um
// teste de integração simular "usuário já confirmou o e-mail" é marcar isso
// direto no banco.
async function verifyEmail(email: string) {
  const { schema } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, email));
}

async function signUpAndSignIn(email: string, password = 'correct horse battery staple 1') {
  const c = client();
  const signUp = await c.post('/api/auth/sign-up/email', {
    name: email.split('@')[0],
    email,
    password,
    phone: '5511999999999',
  });
  if (signUp.response.status >= 400) {
    console.error('sign-up failed', signUp.response.status, signUp.body);
  }
  await verifyEmail(email);
  const { response, body } = await c.post('/api/auth/sign-in/email', { email, password });
  if (response.status >= 400) {
    console.error('sign-in failed', response.status, body);
  }
  expect(response.status).toBe(200);
  return c;
}

describe('sessão', () => {
  it('login/logout: /me exige sessão, sign-out revoga o cookie', async () => {
    const c = await signUpAndSignIn('alice@example.com');

    const me = await c.get('/api/me');
    expect(me.response.status).toBe(200);
    expect(me.body.user.email).toBe('alice@example.com');
    expect(me.body.orgMemberships).toEqual([]);

    await c.post('/api/auth/sign-out', {});
    const afterSignOut = await c.get('/api/me');
    expect(afterSignOut.response.status).toBe(401);
  });

  it('sem sessão nenhuma, /me é 401', async () => {
    const anonymous = client();
    const { response } = await anonymous.get('/api/me');
    expect(response.status).toBe(401);
  });
});

describe('organizações e isolamento (BOLA)', () => {
  it('criar organização torna o criador owner', async () => {
    const c = await signUpAndSignIn('bob@example.com');

    const created = await c.post('/api/organizations', { name: 'Loja do Bob' });
    expect(created.response.status).toBe(201);
    const organizationId = created.body.id as string;

    const me = await c.get('/api/me');
    expect(me.body.orgMemberships).toEqual([{ organizationId, role: 'owner' }]);

    const store = await c.post(`/api/organizations/${organizationId}/stores`, {
      name: 'Loja principal',
    });
    expect(store.response.status).toBe(201);
  });

  it('usuário de uma organização não lê nem cria loja em outra (BOLA)', async () => {
    const owner = await signUpAndSignIn('carol@example.com');
    const outsider = await signUpAndSignIn('dave@example.com');

    const org = await owner.post('/api/organizations', { name: 'Loja da Carol' });
    const organizationId = org.body.id as string;

    const readAttempt = await outsider.get(`/api/organizations/${organizationId}`);
    expect(readAttempt.response.status).toBe(403);

    const storeAttempt = await outsider.post(`/api/organizations/${organizationId}/stores`, {
      name: 'loja invasora',
    });
    expect(storeAttempt.response.status).toBe(403);
  });
});

describe('MFA e elevação de plataforma', () => {
  it('/platform/elevate exige two-factor habilitado', async () => {
    const c = await signUpAndSignIn('erin@example.com');
    const { response } = await c.post('/api/platform/elevate', { code: '000000' });
    expect(response.status).toBe(400);
  });

  it('platform_admin sem elevação recente não concede papéis; com TOTP válido, concede', async () => {
    const admin = await signUpAndSignIn('frank@example.com', 'correct horse battery staple 2');
    const target = await signUpAndSignIn('grace@example.com', 'correct horse battery staple 3');
    const meTarget = await target.get('/api/me');
    const targetUserId = meTarget.body.user.id as string;
    // platform.service.ts (item 3/8 da auditoria de segurança do login):
    // conceder papel de plataforma exige que o ALVO já tenha 2FA próprio
    // habilitado, não só quem concede. Achado real (two-factor/index.mjs):
    // `/two-factor/enable` sozinho NÃO marca `twoFactorEnabled=true` (só
    // gera o segredo) a menos que `skipVerificationOnEnable` esteja
    // configurado (não está aqui) — só o primeiro `/verify-totp` bem-sucedido
    // confirma o cadastro de verdade e vira a flag.
    const targetEnable = await target.post('/api/auth/two-factor/enable', {
      password: 'correct horse battery staple 3',
    });
    const targetSecret = secretFromTotpUri(targetEnable.body.totpURI as string);
    await target.post('/api/auth/two-factor/verify-totp', { code: totpFromSecret(targetSecret) });

    // Bootstrap direto no banco (mesmo mecanismo do script de operação, sem
    // passar pela API) — mas ainda sujeito a RLS via app_runtime, com
    // platformStaff:true simulando o mesmo caminho confiável que um script
    // operacional real usaria (ver bootstrap-platform-admin.ts).
    const { schema, withRequestContext } = await import('@fintech-titans/db');
    const { db } = await import('../src/db.js');
    const meAdmin = await admin.get('/api/me');
    await withRequestContext(db, { userId: meAdmin.body.user.id, platformStaff: true }, (tx) =>
      tx.insert(schema.platformRoleAssignments).values({
        userId: meAdmin.body.user.id,
        role: 'platform_admin',
        grantedBy: meAdmin.body.user.id,
        status: 'active',
      }),
    );

    const withoutElevation = await admin.post('/api/platform/role-assignments', {
      userId: targetUserId,
      role: 'platform_support',
    });
    expect(withoutElevation.response.status).toBe(403);

    const enable = await admin.post('/api/auth/two-factor/enable', {
      password: 'correct horse battery staple 2',
    });
    expect(enable.response.status).toBe(200);
    const secret = secretFromTotpUri(enable.body.totpURI as string);
    const code = totpFromSecret(secret);

    const elevate = await admin.post('/api/platform/elevate', { code });
    if (elevate.response.status >= 400) {
      console.error('elevate failed', elevate.response.status, elevate.body);
    }
    expect(elevate.response.status).toBe(201);

    const grant = await admin.post('/api/platform/role-assignments', {
      userId: targetUserId,
      role: 'platform_support',
    });
    if (grant.response.status >= 400) {
      console.error('grant failed', grant.response.status, grant.body);
    }
    expect(grant.response.status).toBe(201);
    expect(grant.body.status).toBe('active');
  });
});
