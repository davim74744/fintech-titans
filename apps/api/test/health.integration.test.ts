import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase } from './setup.js';

/**
 * `/api/live`/`/api/ready` (health.controller.ts) — `ready` passou a checar
 * Postgres/Redis de verdade em vez de devolver `{status:'ok'}` fixo (achado
 * da revisão geral pós-T19: o comentário "T05+ verifica dependências aqui"
 * nunca tinha sido implementado).
 *
 * O caso "Redis fora do ar" é testado chamando `HealthService.checkReady()`
 * direto (sem passar pela app inteira via HTTP) — derrubar o container Redis
 * com `RealtimeModule` ativo na mesma app expõe uma rejeição interna do
 * ioredis (reconexão automática de `RealtimeSubscriberService`) fora de
 * qualquer `try/catch` nosso; `apps/api/src/process-guards.ts` já cobre isso
 * em produção (`main.ts` registra o guard no boot), mas não é o que este
 * teste precisa provar — aqui o alvo é só a lógica de `HealthService`.
 */

let container: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let app: NestFastifyApplication;

const TEST_PORT = 34550;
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

describe('health', () => {
  it('/api/live nunca checa dependências — sempre 200 enquanto o processo responde', async () => {
    const response = await fetch(`${baseUrl}/api/live`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('/api/ready é 200 com Postgres e Redis reais no ar', async () => {
    const response = await fetch(`${baseUrl}/api/ready`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: 'ok', database: true, redis: true });
  });
});

describe('HealthService.checkReady — Redis fora do ar (unit, sem RealtimeModule na jogada)', () => {
  it('database segue true (Postgres real intacto); redis vira false com nada escutando na porta', async () => {
    const { HealthService } = await import('../src/health/health.service.js');
    const originalRedisUrl = process.env.REDIS_URL;
    process.env.REDIS_URL = 'redis://127.0.0.1:1'; // porta reservada — ninguém escuta aqui

    try {
      const health = new HealthService();
      const result = await health.checkReady();
      expect(result).toEqual({ ready: false, database: true, redis: false });
    } finally {
      process.env.REDIS_URL = originalRedisUrl;
    }
  }, 15_000);
});
