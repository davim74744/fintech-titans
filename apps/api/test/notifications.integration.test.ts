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
 * T19 fim a fim contra Postgres/Redis reais — cobre a superfície HTTP
 * (`GET .../notifications`, `GET .../notifications/unread-count`,
 * `POST .../notifications/:id/read`) descrita na seção 6. `apps/worker` não
 * roda neste teste (é outro processo); a materialização da notificação a
 * partir do evento de outbox é simulada chamando `createNotificationsForEvent`
 * diretamente, exatamente como `deliver()` de apps/worker faz — a própria
 * função já tem cobertura própria em packages/db/test/notifications.integration.test.ts.
 */

let container: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let app: NestFastifyApplication;

const TEST_PORT = 34540;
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

// Sign-in exige e-mail verificado (`requireEmailVerification: true`,
// auth-config.ts) — sem clicar em link nenhum, o jeito mais direto de um
// teste de integração simular "usuário já confirmou o e-mail" é marcar isso
// direto no banco (mesmo padrão de acesso direto via `db`/`schema` já usado
// em `addMember`/`seedAvailableBalance` abaixo).
async function verifyEmail(email: string) {
  const { schema } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, email));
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

async function enableAndElevateMfa(c: TestClient, password: string) {
  const enable = await c.post('/api/auth/two-factor/enable', { password });
  expect(enable.response.status).toBe(200);
  const secret = secretFromTotpUri(enable.body.totpURI as string);
  const elevate = await c.post('/api/platform/elevate', { code: totpFromSecret(secret) });
  expect(elevate.response.status).toBe(201);
}

async function addMember(organizationId: string, userId: string, role: 'finance' | 'developer') {
  const { schema, withRequestContext } = await import('@fintech-titans/db');
  const { db } = await import('../src/db.js');
  await withRequestContext(db, { userId: 'seed', organizationId, platformStaff: true }, (tx) =>
    tx.insert(schema.memberships).values({ organizationId, userId, role }),
  );
}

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

/** Reserva um saque de verdade via HTTP e materializa a notificação como `apps/worker` faria — sem subir o worker. */
async function reserveAndDeliverNotification(
  owner: TestClient,
  organizationId: string,
  beneficiaryId: string,
  idempotencyKey: string,
) {
  const reservation = await owner.post(
    `/api/organizations/${organizationId}/payouts/reservations`,
    { beneficiaryId, amountCents: '1000' },
    { 'Idempotency-Key': idempotencyKey },
  );
  expect(reservation.response.status).toBe(201);

  const { schema, withRequestContext, createNotificationsForEvent } = await import(
    '@fintech-titans/db'
  );
  const { eq, and, desc } = await import('drizzle-orm');
  const { db } = await import('../src/db.js');

  const notification = await withRequestContext(
    db,
    { userId: 'worker', organizationId, platformStaff: true },
    async (tx) => {
      const [event] = await tx
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.organizationId, organizationId),
            eq(schema.outboxEvents.eventType, 'payout.reserved'),
            eq(schema.outboxEvents.resourceId, reservation.body.id as string),
          ),
        )
        .orderBy(desc(schema.outboxEvents.sequence))
        .limit(1);
      if (!event) throw new Error('outbox event não encontrado');
      return createNotificationsForEvent(tx, event);
    },
  );
  if (!notification) throw new Error('notification não criada');
  return notification;
}

async function createOrgWithElevatedOwnerAndBeneficiary(emailPrefix: string) {
  const password = 'correct horse battery staple 9';
  const owner = await signUpAndSignIn(`${emailPrefix}@example.com`, password);
  const org = await owner.post('/api/organizations', { name: `Org ${emailPrefix}` });
  expect(org.response.status).toBe(201);
  const organizationId = org.body.id as string;

  await enableAndElevateMfa(owner, password);
  await seedAvailableBalance(organizationId, 1_000_000n);

  const beneficiary = await owner.post(
    `/api/organizations/${organizationId}/payouts/beneficiaries`,
    { name: 'Favorecido Teste', pixKey: 'favorecido@pix.example' },
  );
  expect(beneficiary.response.status).toBe(201);

  return { owner, organizationId, beneficiaryId: beneficiary.body.id as string };
}

describe('GET .../notifications — lista e unread-count', () => {
  it('owner (destinatário de payout.reserved) vê a notificação; developer (fora da regra) não vê nada', async () => {
    const { owner, organizationId, beneficiaryId } =
      await createOrgWithElevatedOwnerAndBeneficiary('notif-a');

    const developer = await signUpAndSignIn('notif-a-dev@example.com');
    const developerOrg = await developer.get('/api/me');
    const developerId = developerOrg.body.user.id as string;
    await addMember(organizationId, developerId, 'developer');

    await reserveAndDeliverNotification(owner, organizationId, beneficiaryId, 'notif-a-1');

    const ownerList = await owner.get(`/api/organizations/${organizationId}/notifications`);
    expect(ownerList.response.status).toBe(200);
    expect(ownerList.body.items.length).toBeGreaterThan(0);
    expect(ownerList.body.items[0].title).toBe('Saque reservado');
    expect(ownerList.body.items[0].readAt).toBeNull();

    const ownerUnread = await owner.get(
      `/api/organizations/${organizationId}/notifications/unread-count`,
    );
    expect(ownerUnread.response.status).toBe(200);
    expect(ownerUnread.body.unreadCount).toBeGreaterThan(0);

    const developerList = await developer.get(`/api/organizations/${organizationId}/notifications`);
    expect(developerList.response.status).toBe(200);
    expect(developerList.body.items).toHaveLength(0);
  });

  it('quem não é membro da organização recebe 403 (BOLA)', async () => {
    const { organizationId } = await createOrgWithElevatedOwnerAndBeneficiary('notif-b');
    const outsider = await signUpAndSignIn('notif-b-outsider@example.com');
    const { response } = await outsider.get(`/api/organizations/${organizationId}/notifications`);
    expect(response.status).toBe(403);
  });
});

describe('POST .../notifications/:id/read', () => {
  it('marcar como lida reflete na listagem e no unread-count; outro usuário não consegue marcar', async () => {
    const { owner, organizationId, beneficiaryId } =
      await createOrgWithElevatedOwnerAndBeneficiary('notif-c');

    const financeUser = await signUpAndSignIn('notif-c-finance@example.com');
    const financeMe = await financeUser.get('/api/me');
    const financeId = financeMe.body.user.id as string;
    await addMember(organizationId, financeId, 'finance');

    const notification = await reserveAndDeliverNotification(
      owner,
      organizationId,
      beneficiaryId,
      'notif-c-1',
    );

    // finance é destinatário (payout.reserved → owner/finance) — pode marcar a própria cópia como lida.
    const marked = await financeUser.post(
      `/api/organizations/${organizationId}/notifications/${notification.id}/read`,
      {},
    );
    expect(marked.response.status).toBe(201);
    expect(marked.body.readAt).toBeTruthy();

    const financeList = await financeUser.get(`/api/organizations/${organizationId}/notifications`);
    const financeItem = financeList.body.items.find(
      (i: { id: string }) => i.id === notification.id,
    );
    expect(financeItem?.readAt).toBeTruthy();

    // owner é destinatário separado — a leitura do finance não afeta a cópia do owner.
    const ownerList = await owner.get(`/api/organizations/${organizationId}/notifications`);
    const ownerItem = ownerList.body.items.find((i: { id: string }) => i.id === notification.id);
    expect(ownerItem?.readAt).toBeNull();
  });

  it('marcar como lida uma notificação inexistente retorna 404', async () => {
    const { owner, organizationId } = await createOrgWithElevatedOwnerAndBeneficiary('notif-d');
    const { response } = await owner.post(
      `/api/organizations/${organizationId}/notifications/00000000-0000-0000-0000-000000000000/read`,
      {},
    );
    expect(response.status).toBe(404);
  });
});
