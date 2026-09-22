import { Redis } from 'ioredis';

/**
 * `maxRetriesPerRequest: null` é exigido pelo BullMQ pra conexões de Worker
 * (deixa o BullMQ controlar sua própria política de retry/bloqueio de
 * comando, em vez do ioredis desistir sozinho no meio de um `BLPOP`).
 */
export function createRedisConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, { maxRetriesPerRequest: null });
}
