import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { REALTIME_PUBSUB_CHANNEL, type RealtimePubSubMessage } from '@fintech-titans/contracts';
import { createDb, enqueueOutboxEvent, schema, withRequestContext } from '@fintech-titans/db';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestClient } from './client.js';
import { startTestDatabase } from './setup.js';
import { collectSseEvents, SseReader } from './sse-client.js';

/**
 * T09A fim a fim — Postgres real, Redis real, DUAS instâncias de apps/api
 * de verdade (portas diferentes, mesmo Postgres/Redis) — a prova concreta
 * de "duas réplicas" exigida pela "Validação" da tarefa. O worker não é
 * subido aqui: o `publish` no Redis Pub/Sub é feito diretamente no teste,
 * com a MESMA forma de mensagem que apps/worker produziria de verdade
 * (ambos os lados importam o mesmo tipo de `@fintech-titans/contracts`) —
 * isola o que este teste cobre (assinatura, autorização, fan-out,
 * recuperação) do que já foi provado em
 * apps/worker/test/outbox.integration.test.ts (T09: que o worker de fato
 * publica o evento certo).
 */

let pgContainer: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let appA: NestFastifyApplication;
let appB: NestFastifyApplication;
let publisher: Redis;
let ownerConnectionUri: string;

const PORT_A = 34530;
const PORT_B = 34531;
const baseUrlA = `http://127.0.0.1:${PORT_A}`;
const baseUrlB = `http://127.0.0.1:${PORT_B}`;
const HEARTBEAT_MS = 200;

beforeAll(async () => {
  const [database, redis] = await Promise.all([
    startTestDatabase(),
    new RedisContainer('redis:8-alpine').start(),
  ]);
  pgContainer = database.container;
  redisContainer = redis;
  ownerConnectionUri = database.connectionUri;

  process.env.DATABASE_URL = database.runtimeConnectionUri;
  process.env.AUTH_SECRET = 'integration-test-secret-do-not-use-in-prod-000';
  process.env.APP_ORIGIN = baseUrlA;
  process.env.REDIS_URL = redis.getConnectionUrl();
  process.env.REALTIME_HEARTBEAT_INTERVAL_MS = String(HEARTBEAT_MS);

  const { AppModule } = await import('../src/app.module.js');
  const { registerAuthRoutes } = await import('../src/auth/register-auth-routes.js');

  const authSecret = process.env.AUTH_SECRET;
  if (!authSecret) throw new Error('AUTH_SECRET não definida');

  async function bootInstance(port: number): Promise<NestFastifyApplication> {
    const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: ['error', 'warn'],
    });
    app.setGlobalPrefix('api');
    const fastify = app.getHttpAdapter().getInstance();
    await fastify.register(helmet);
    await fastify.register(cookie, { secret: authSecret });
    registerAuthRoutes(fastify);
    await app.listen({ port, host: '127.0.0.1' });
    return app;
  }

  [appA, appB] = await Promise.all([bootInstance(PORT_A), bootInstance(PORT_B)]);
  publisher = new Redis(redis.getConnectionUrl());
}, 180_000);

afterAll(async () => {
  await publisher?.quit();
  await appA?.close();
  await appB?.close();
  await pgContainer?.stop();
  await redisContainer?.stop();
});

// Sign-in exige e-mail verificado (`requireEmailVerification: true`,
// auth-config.ts) — sem clicar em link nenhum, o jeito mais direto de um
// teste de integração simular "usuário já confirmou o e-mail" é marcar isso
// direto no banco (mesma conexão dona usada acima, fora de RLS).
async function verifyEmail(email: string) {
  const ownerDb = createDb(ownerConnectionUri);
  await ownerDb
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.email, email));
}

async function signUpAndSignIn(
  baseUrl: string,
  email: string,
  password = 'correct horse battery staple 1',
) {
  const c = new TestClient(baseUrl);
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

async function createOrg(client: TestClient, name: string) {
  const { response, body } = await client.post('/api/organizations', { name });
  expect(response.status).toBe(201);
  return body.id as string;
}

function publishEvent(organizationId: string, overrides: Partial<RealtimePubSubMessage> = {}) {
  const message: RealtimePubSubMessage = {
    sequence: String(Date.now()),
    organizationId,
    outboxEventType: 'payout.reserved',
    resourceType: 'payout_intent',
    resourceId: randomUUID(),
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
  return publisher.publish(REALTIME_PUBSUB_CHANNEL, JSON.stringify(message));
}

describe('SSE — conecta, autoriza e recebe sync.required imediatamente', () => {
  it('primeiro evento da conexão é sempre sync.required', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'sse-a@example.com');
    const organizationId = await createOrg(owner, 'Org SSE A');

    const response = await owner.request(
      `/api/internal/events?context=store&organizationId=${organizationId}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const [first] = await collectSseEvents(response, 1);
    expect(first?.event).toBe('sync.required');
  });

  it('sem organizationId no contexto store é 400', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'sse-noorg@example.com');
    const { response } = await owner.json('/api/internal/events?context=store');
    expect(response.status).toBe(400);
  });

  it('usuário de fora da organização não consegue nem abrir o stream (BOLA)', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'sse-owner2@example.com');
    const organizationId = await createOrg(owner, 'Org SSE Privada');
    const outsider = await signUpAndSignIn(baseUrlA, 'sse-outsider@example.com');

    const { response } = await outsider.json(
      `/api/internal/events?context=store&organizationId=${organizationId}`,
    );
    expect(response.status).toBe(403);
  });
});

describe('SSE — fan-out entre duas réplicas via Redis Pub/Sub', () => {
  it('evento publicado chega em conexões nas DUAS instâncias, isolado por organização', async () => {
    const password = 'correct horse battery staple 7';
    const ownerA = await signUpAndSignIn(baseUrlA, 'fanout-owner@example.com', password);
    const organizationId = await createOrg(ownerA, 'Org Fanout');

    // Mesma conta, sessão independente na instância B — cookies não
    // atravessam instâncias, então autentica de novo lá.
    const ownerOnB = new TestClient(baseUrlB);
    const signInOnB = await ownerOnB.post('/api/auth/sign-in/email', {
      email: 'fanout-owner@example.com',
      password,
    });
    expect(signInOnB.response.status).toBe(200);

    const otherOwner = await signUpAndSignIn(baseUrlA, 'fanout-other@example.com');
    const otherOrganizationId = await createOrg(otherOwner, 'Org Fanout Outra');

    const [responseA, responseOnB, responseOther] = await Promise.all([
      ownerA.request(`/api/internal/events?context=store&organizationId=${organizationId}`),
      ownerOnB.request(`/api/internal/events?context=store&organizationId=${organizationId}`),
      otherOwner.request(
        `/api/internal/events?context=store&organizationId=${otherOrganizationId}`,
      ),
    ]);

    // Conta folgada (não só 2): com HEARTBEAT_MS curto pra teste, um ou
    // mais heartbeats podem chegar intercalados antes do `payout.updated`
    // publicado abaixo — o teste quer ver esse evento em algum lugar da
    // janela, não necessariamente na segunda posição.
    const eventsAPromise = collectSseEvents(responseA, 4, HEARTBEAT_MS * 8);
    const eventsOnBPromise = collectSseEvents(responseOnB, 4, HEARTBEAT_MS * 8);
    const eventsOtherPromise = collectSseEvents(responseOther, 1, 1500); // só o sync.required inicial

    // dá tempo das 3 conexões terminarem o handshake antes de publicar
    await new Promise((resolve) => setTimeout(resolve, 300));
    await publishEvent(organizationId);

    const [eventsA, eventsOnB, eventsOther] = await Promise.all([
      eventsAPromise,
      eventsOnBPromise,
      eventsOtherPromise,
    ]);

    expect(eventsA.some((e) => e.event === 'payout.updated')).toBe(true);
    expect(eventsOnB.some((e) => e.event === 'payout.updated')).toBe(true);
    expect(eventsOther.every((e) => e.event !== 'payout.updated')).toBe(true);
  });
});

describe('SSE — heartbeat e reconciliação por sequência', () => {
  it('heartbeat chega periodicamente', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'heartbeat@example.com');
    const organizationId = await createOrg(owner, 'Org Heartbeat');

    const response = await owner.request(
      `/api/internal/events?context=store&organizationId=${organizationId}`,
    );
    const events = await collectSseEvents(response, 2, HEARTBEAT_MS * 5);
    expect(events.some((e) => e.event === 'heartbeat')).toBe(true);
  });

  it('evento gravado no banco sem publicar no Pub/Sub ainda é detectado no próximo heartbeat (sync.required)', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'reconcile@example.com');
    const organizationId = await createOrg(owner, 'Org Reconcile');

    const response = await owner.request(
      `/api/internal/events?context=store&organizationId=${organizationId}`,
    );
    // Consome só o sync.required inicial antes de simular a perda, mantendo
    // o MESMO reader vivo pra ler mais depois (um stream só aceita um
    // `getReader()` — ver test/sse-client.ts).
    const reader = new SseReader(response);
    await reader.read(1);

    // Simula "a mensagem do Pub/Sub se perdeu": grava o outbox direto no
    // banco, sem publicar nada no Redis.
    const { db } = await import('../src/db.js');
    await withRequestContext(db, { userId: 'test', organizationId }, (tx) =>
      enqueueOutboxEvent(tx, {
        organizationId,
        eventType: 'payout.reserved',
        resourceType: 'payout_intent',
        resourceId: randomUUID(),
        payload: {},
      }),
    );

    const events = await reader.read(1, HEARTBEAT_MS * 6);
    await reader.close();
    expect(events.some((e) => e.event === 'sync.required')).toBe(true);
  });
});

describe('SSE — revogação de acesso encerra o stream', () => {
  it('perder a membership da organização faz o stream terminar no próximo heartbeat', async () => {
    const owner = await signUpAndSignIn(baseUrlA, 'revoke@example.com');
    const organizationId = await createOrg(owner, 'Org Revoke');

    const response = await owner.request(
      `/api/internal/events?context=store&organizationId=${organizationId}`,
    );
    const reader = new SseReader(response);
    await reader.read(1); // sync.required inicial

    // Revoga via conexão dona (fora de RLS) — apaga a única membership da org.
    const ownerDb = createDb(ownerConnectionUri);
    await ownerDb
      .delete(schema.memberships)
      .where(eq(schema.memberships.organizationId, organizationId));

    // O stream não deve entregar mais nada: o handler chama `subject.complete()`
    // no próximo heartbeat, e o Fastify encerra a conexão.
    const remaining = await reader.read(1, HEARTBEAT_MS * 6);
    await reader.close();
    expect(remaining).toHaveLength(0);
  });
});
