import { Redis } from 'ioredis';

/**
 * Achado real (auditoria de segurança do login, item 8, retomado): o rate
 * limit do Better Auth (`rateLimit`, auth-config.ts) rodava com
 * `storage: 'memory'` (padrão) — não compartilhado entre réplicas da API,
 * então um ataque distribuído contra vários processos reseta o contador em
 * cada um. `REDIS_URL` já é infraestrutura obrigatória desta app (BullMQ,
 * realtime pub/sub — `main.ts` recusa subir sem ela), então usar Redis como
 * `secondaryStorage` do Better Auth não introduz um serviço novo, só reusa
 * o que já existe. Implementa a interface `SecondaryStorage` oficial
 * (get/getAndDelete/increment/set/delete) — ponto de extensão documentado,
 * não armazenamento próprio.
 *
 * Conexão dedicada, module-level (mesmo padrão do `db` em `../db.ts`) — não
 * é a conexão de subscribe do realtime (essa fica travada em modo
 * pub/sub, não aceita comandos normais, ver realtime-subscriber.service.ts).
 */
const redisUrl = process.env.REDIS_URL;
if (!redisUrl) {
  throw new Error('REDIS_URL não definida');
}

const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });

export const redisSecondaryStorage = {
  async get(key: string) {
    return redis.get(key);
  },
  async getAndDelete(key: string) {
    const value = await redis.get(key);
    if (value !== null) await redis.del(key);
    return value;
  },
  async increment(key: string, ttl: number) {
    const value = await redis.incr(key);
    // TTL só na criação (contrato da interface): incrementos seguintes não
    // devem estender a janela. Pequena janela de corrida entre incr/expire
    // é aceitável aqui — mesma característica do limitador em memória que
    // isto substitui, não uma trava distribuída perfeita.
    if (value === 1) await redis.expire(key, ttl);
    return value;
  },
  async set(key: string, value: string, ttl?: number) {
    if (ttl) await redis.set(key, value, 'EX', ttl);
    else await redis.set(key, value);
  },
  async delete(key: string) {
    await redis.del(key);
  },
};
