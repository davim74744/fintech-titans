import { connect } from 'node:net';
import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { db } from '../db.js';

/**
 * Checagem real de dependências pro readiness probe (health.controller.ts) —
 * antes retornava `{status:'ok'}` fixo desde T04, apesar do comentário "T05+
 * verifica dependências aqui" (nunca implementado).
 *
 * Redis é checado com um socket TCP cru falando RESP na mão (`node:net`),
 * não com um cliente ioredis: uma instância `Redis` nova a cada chamada,
 * mesmo com `retryStrategy` desligado e `lazyConnect`, ainda dispara
 * internamente o `closeHandler` de `event_handler.js` quando a conexão cai —
 * que rejeita uma promise interna do próprio ioredis fora de qualquer
 * `try/catch` nosso, virando uma unhandled rejection (achado reproduzido
 * pelo teste deste serviço: matar o Redis a meio de uma tentativa de conexão
 * derrubava o processo mesmo com `connect()`/`ping()` ambos dentro de
 * try/catch). Um socket cru não tem esse ciclo de vida — só "abriu" ou "não
 * abriu/caiu", sem fila de comandos nem reconexão automática.
 *
 * O handshake TCP sozinho não basta: em Docker Desktop no Windows, a porta
 * mapeada continua aceitando `connect` por um tempo depois do container
 * parado (o proxy de porta do Docker Desktop não cai junto com o container) —
 * reproduzido durante o próprio teste deste serviço. Por isso mandamos um
 * `PING` de verdade no protocolo RESP e exigimos `+PONG` de volta.
 */
@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  async checkReady(): Promise<{ ready: boolean; database: boolean; redis: boolean }> {
    const [database, redis] = await Promise.all([this.checkDatabase(), this.checkRedis()]);
    return { ready: database && redis, database, redis };
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await db.execute(sql`select 1`);
      return true;
    } catch (error) {
      this.logger.warn({ error }, 'readiness check: database unavailable');
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) return false;

    let host: string;
    let port: number;
    try {
      const parsed = new URL(redisUrl);
      host = parsed.hostname;
      port = Number(parsed.port || 6379);
    } catch (error) {
      this.logger.warn({ error }, 'readiness check: REDIS_URL inválida');
      return false;
    }

    return new Promise<boolean>((resolve) => {
      const socket = connect({ host, port, timeout: 2000 });
      const finish = (ok: boolean, error?: unknown) => {
        socket.removeAllListeners();
        socket.destroy();
        if (!ok) this.logger.warn({ error }, 'readiness check: redis unavailable');
        resolve(ok);
      };
      socket.once('connect', () => socket.write('*1\r\n$4\r\nPING\r\n'));
      socket.once('data', (chunk) => finish(chunk.toString('utf8').startsWith('+PONG')));
      socket.once('timeout', () => finish(false, new Error('connection timed out')));
      socket.once('error', (error) => finish(false, error));
    });
  }
}
