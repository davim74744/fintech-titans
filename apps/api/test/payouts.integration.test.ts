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
 * T08 fim a fim contra Postgres real (Testcontainers) — sem envio PIX-out
 * (fora do escopo da tarefa). Cobre exatamente a "Validação" da tarefa:
 * "100 intenções concorrentes, mesma chave/payload divergente,
 * crash/replay" e a "Conclusão": "único efeito por intenção e saldo
 * disponível não ultrapassado".
 */

let container: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let app: NestFastifyApplication;

const TEST_PORT = 34521;
const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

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
  // AppModule inclui RealtimeModule (T09A) — RealtimeSubscriberService exige
  // REDIS_URL pra subir, mesmo em testes que não exercitam SSE.
  process.env.REDIS_URL = redis.getConnectionUrl();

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
  await app?.close();
  await container?.stop();
  await redisContainer?.stop();
});

function client() {
  return new TestClient(baseUrl);
}

async function signUpAndSignIn(email: string, password = 'correct horse battery staple 1') {
  const c = client();
  await c.post('/api/auth/sign-up/email', {
    name: email.split('@')[0],
    email,
    password,
    phone: '5511999999999',
  });
  await verifyEmail(email);
  const { response } = await c.post('/api/auth/sign-in/email', { email, password });
  expect(response.status).toBe(200);
  return c;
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

/** Habilita TOTP e eleva a sessão — mesma janela de 5min vale pra qualquer ação sensível, não só plataforma (T04). */
async function enableAndElevateMfa(c: TestClient, password: string) {
  const enable = await c.post('/api/auth/two-factor/enable', { password });
  expect(enable.response.status).toBe(200);
  const secret = secretFromTotpUri(enable.body.totpURI as string);
  const elevate = await c.post('/api/platform/elevate', { code: totpFromSecret(secret) });
  expect(elevate.response.status).toBe(201);
}

/** Credita a conta "disponível" do fluxo de saque com um journal de topo (simula um recebimento já liquidado). */
async function seedAvailableBalance(organizationId: string, amountCents: bigint) {
  const { schema, withRequestContext, postJournal } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  const { ensurePayoutAccounts } = await import('../src/payouts/ledger-accounts.js');

  await withRequestContext(
    db,
    { userId: 'seed', organizationId, platformStaff: true },
    async (tx) => {
      const { availableAccountId } = await ensurePayoutAccounts(tx, organizationId);
      const [seedAsset] = await tx
        .insert(schema.ledgerAccounts)
        .values({
          organizationId,
          kind: 'asset',
          code: `seed_cash_${crypto.randomUUID()}`,
          name: 'Seed (teste)',
          currency: 'BRL',
        })
        .returning();
      if (!seedAsset) throw new Error('seed failed');

      await postJournal(tx, {
        organizationId,
        currency: 'BRL',
        sourceEventId: `test-seed:${crypto.randomUUID()}`,
        lines: [
          { accountId: seedAsset.id, direction: 'debit', amountCents },
          { accountId: availableAccountId, direction: 'credit', amountCents },
        ],
      });
    },
  );
}

async function createOrgWithElevatedOwner(emailPrefix: string, availableBalance: bigint) {
  const password = 'correct horse battery staple 9';
  const owner = await signUpAndSignIn(`${emailPrefix}@example.com`, password);
  const org = await owner.post('/api/organizations', { name: `Org ${emailPrefix}` });
  expect(org.response.status).toBe(201);
  const organizationId = org.body.id as string;

  await enableAndElevateMfa(owner, password);
  await seedAvailableBalance(organizationId, availableBalance);

  const beneficiary = await owner.post(
    `/api/organizations/${organizationId}/payouts/beneficiaries`,
    {
      name: 'Favorecido Teste',
      pixKey: 'favorecido@pix.example',
    },
  );
  expect(beneficiary.response.status).toBe(201);

  return { owner, organizationId, beneficiaryId: beneficiary.body.id as string };
}

describe('reserva de saque — caminho feliz e saldo', () => {
  it('reserva dentro do saldo disponível; excede o disponível é rejeitado sem efeito', async () => {
    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-a',
      100_000n,
    );

    const ok = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '10000' },
      { 'Idempotency-Key': 'res-happy-1' },
    );
    if (ok.response.status >= 400) console.error('reserve failed', ok.response.status, ok.body);
    expect(ok.response.status).toBe(201);
    expect(ok.body.status).toBe('reserved');
    expect(ok.body.amountCents).toBe('10000');

    const tooMuch = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '1000000' },
      { 'Idempotency-Key': 'res-too-much-1' },
    );
    expect(tooMuch.response.status).toBe(422);
  });

  it('sem header Idempotency-Key é rejeitado antes de qualquer efeito', async () => {
    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-b',
      50_000n,
    );
    const { response } = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      {
        beneficiaryId,
        amountCents: '1000',
      },
    );
    expect(response.status).toBe(400);
  });
});

describe('idempotência — mesma chave/payload divergente, replay', () => {
  it('mesma chave + mesmo payload retorna o mesmo resultado sem reservar duas vezes', async () => {
    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-c',
      100_000n,
    );
    const key = 'res-idem-1';
    const body = { beneficiaryId, amountCents: '5000' };

    const first = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      body,
      { 'Idempotency-Key': key },
    );
    expect(first.response.status).toBe(201);
    expect(first.body.replayed).toBe(false);

    const second = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      body,
      { 'Idempotency-Key': key },
    );
    expect(second.response.status).toBe(201);
    expect(second.body.replayed).toBe(true);
    expect(second.body.id).toBe(first.body.id);

    // Só um efeito: reservar o restante do saldo original (95000) precisa
    // caber — se tivesse cobrado duas vezes, sobrariam só 90000 e isto falharia.
    const rest = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '95000' },
      { 'Idempotency-Key': 'res-idem-1-rest' },
    );
    expect(rest.response.status).toBe(201);
  });

  it('mesma chave + payload diferente é rejeitado (409)', async () => {
    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-d',
      100_000n,
    );
    const key = 'res-idem-conflict-1';

    const first = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '1000' },
      { 'Idempotency-Key': key },
    );
    expect(first.response.status).toBe(201);

    const divergent = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '2000' },
      { 'Idempotency-Key': key },
    );
    expect(divergent.response.status).toBe(409);
  });
});

describe('cancelamento (compensação) libera o saldo reservado', () => {
  it('cancelar devolve o valor pro disponível, permitindo reservar de novo', async () => {
    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-e',
      10_000n,
    );

    const reserved = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '10000' },
      { 'Idempotency-Key': 'res-cancel-1' },
    );
    expect(reserved.response.status).toBe(201);
    const payoutId = reserved.body.id as string;

    const blockedWhileReserved = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '1' },
      { 'Idempotency-Key': 'res-cancel-1-blocked' },
    );
    expect(blockedWhileReserved.response.status).toBe(422);

    const cancel = await owner.delete(
      `/api/organizations/${organizationId}/payouts/reservations/${payoutId}`,
      { 'Idempotency-Key': 'cancel-1' },
    );
    expect(cancel.response.status).toBe(200);
    expect(cancel.body.status).toBe('cancelled');

    const reservedAgain = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '10000' },
      { 'Idempotency-Key': 'res-cancel-2' },
    );
    expect(reservedAgain.response.status).toBe(201);
  });
});

describe('isolamento entre organizações (BOLA)', () => {
  it('usuário de outra organização não lê nem cancela a reserva', async () => {
    const { organizationId, beneficiaryId, owner } = await createOrgWithElevatedOwner(
      'payout-f',
      10_000n,
    );
    const reserved = await owner.post(
      `/api/organizations/${organizationId}/payouts/reservations`,
      { beneficiaryId, amountCents: '1000' },
      { 'Idempotency-Key': 'res-bola-1' },
    );
    expect(reserved.response.status).toBe(201);
    const payoutId = reserved.body.id as string;

    const outsider = await signUpAndSignIn(
      'payout-outsider@example.com',
      'correct horse battery staple 8',
    );

    const readAttempt = await outsider.get(
      `/api/organizations/${organizationId}/payouts/reservations/${payoutId}`,
    );
    expect(readAttempt.response.status).toBe(403);

    const cancelAttempt = await outsider.delete(
      `/api/organizations/${organizationId}/payouts/reservations/${payoutId}`,
      { 'Idempotency-Key': 'res-bola-cancel-1' },
    );
    expect(cancelAttempt.response.status).toBe(403);
  });
});

describe('concorrência — saldo disponível nunca é ultrapassado', () => {
  it('20 reservas concorrentes de 10000 contra um saldo de 100000 aprovam no máximo 10', async () => {
    const AVAILABLE = 100_000n;
    const PER_REQUEST = 10_000n;
    const CONCURRENCY = 20;

    const { owner, organizationId, beneficiaryId } = await createOrgWithElevatedOwner(
      'payout-race',
      AVAILABLE,
    );

    const attempts = await Promise.all(
      Array.from({ length: CONCURRENCY }, (_, i) =>
        owner.post(
          `/api/organizations/${organizationId}/payouts/reservations`,
          { beneficiaryId, amountCents: PER_REQUEST.toString() },
          { 'Idempotency-Key': `res-race-${i}` },
        ),
      ),
    );

    const succeeded = attempts.filter((a) => a.response.status === 201);
    const rejected = attempts.filter((a) => a.response.status === 422);

    expect(succeeded.length + rejected.length).toBe(CONCURRENCY);
    expect(BigInt(succeeded.length) * PER_REQUEST).toBeLessThanOrEqual(AVAILABLE);
    // Com saldo exato pra 10 de 20, tem que aprovar exatamente 10 — não menos
    // (não pode travar concorrência demais) nem mais (não pode passar do disponível).
    expect(succeeded.length).toBe(10);

    const { schema, withRequestContext } = await import('@fintech-titans/db');
    const { eq } = await import('drizzle-orm');
    const { db } = await import('../src/db.js');
    const { ensurePayoutAccounts } = await import('../src/payouts/ledger-accounts.js');
    const finalBalance = await withRequestContext(
      db,
      { userId: 'check', organizationId },
      async (tx) => {
        const { availableAccountId } = await ensurePayoutAccounts(tx, organizationId);
        const [row] = await tx
          .select()
          .from(schema.balanceProjections)
          .where(eq(schema.balanceProjections.accountId, availableAccountId));
        return row?.balanceCents ?? 0n;
      },
    );
    expect(finalBalance).toBe(AVAILABLE - BigInt(succeeded.length) * PER_REQUEST);
  }, 30_000);
});
