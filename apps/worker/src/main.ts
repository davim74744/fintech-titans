import {
  createDb,
  createNotificationsForEvent,
  type schema,
  withRequestContext,
} from '@fintech-titans/db';
import { sendTransactionalEmail } from '@fintech-titans/email';
import { Queue } from 'bullmq';
import pino from 'pino';
import { createEmailOutboxWorker } from './events/email-outbox-processor.js';
import { relayPendingEmailOutbox } from './events/email-outbox-relay.js';
import { createOutboxWorker } from './events/outbox-processor.js';
import { relayPendingOutboxEvents } from './events/outbox-relay.js';
import { publishRealtimeEvent } from './events/publish-realtime.js';
import { createRedisConnection } from './redis.js';

/**
 * Ponto de entrada do worker (T09/T09A, seções 10.4/6.1). Três papéis no
 * mesmo processo: o relay (poll periódico do Postgres → BullMQ), o
 * processor (consome os jobs) e a entrega, que agora publica no Redis
 * Pub/Sub (T09A) pra apps/api encaminhar aos streams SSE autorizados.
 * Nenhum papel presume que os outros estão rodando: se o worker inteiro
 * cair, os eventos continuam `pending` no Postgres — fonte durável — e são
 * retomados no próximo boot, sem repetir lançamento nenhum.
 */

const POLL_INTERVAL_MS = Number(process.env.OUTBOX_POLL_INTERVAL_MS ?? 2000);

const logger = pino({ name: 'worker' });

async function bootstrap() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL não definida');
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) throw new Error('REDIS_URL não definida');

  const db = createDb(databaseUrl);
  const connection = createRedisConnection(redisUrl);
  // Conexão dedicada só pra publish — BullMQ usa `connection` pra comandos
  // bloqueantes internos, não misturar com Pub/Sub.
  const publisherConnection = createRedisConnection(redisUrl);
  const queue = new Queue('outbox', { connection });
  const emailQueue = new Queue('email-outbox', { connection });

  /**
   * Entrega real de outros consumidores (e-mail T19, webhooks de parceiro
   * T10+) ainda não existe — por ora, todo evento é publicado no Pub/Sub
   * (T09A) e registrado em log. Isto vira um dispatch por `eventType`
   * conforme cada consumidor for implementado, sem mudar o motor de
   * retry/DLQ do processor.
   *
   * T19 (seção 6): eventos com regra de notificação (`payout.reserved`/
   * `cancelled` por ora) materializam `notifications`/`notification_recipients`
   * numa transação própria, e o PRÓPRIO `enqueueOutboxEvent` dentro dela gera
   * um novo evento `notification.created` — que o relay pega no próximo
   * ciclo e passa por este mesmo `deliver()` de novo, só pra ser publicado no
   * Pub/Sub (não tem regra de notificação pra si mesmo, então não recursiona).
   */
  async function deliver(event: typeof schema.outboxEvents.$inferSelect) {
    const notification = await withRequestContext(
      db,
      { userId: 'notifications-worker', organizationId: event.organizationId, platformStaff: true },
      (tx) => createNotificationsForEvent(tx, event),
    );
    if (notification) {
      logger.info(
        { eventId: event.id, notificationId: notification.id },
        'notification created from outbox event',
      );
    }

    await publishRealtimeEvent(publisherConnection, event);
    logger.info(
      { eventId: event.id, eventType: event.eventType, sequence: event.sequence.toString() },
      'outbox event delivered (published to realtime pub/sub)',
    );
  }

  const worker = createOutboxWorker({ db, connection, deliver });

  worker.on('failed', (job, error) => {
    logger.error({ jobId: job?.id, error: error.message }, 'outbox job handler threw unexpectedly');
  });

  const emailWorker = createEmailOutboxWorker({
    db,
    connection,
    deliver: sendTransactionalEmail,
  });

  emailWorker.on('failed', (job, error) => {
    logger.error({ jobId: job?.id, error: error.message }, 'email outbox job threw unexpectedly');
  });

  const pollTimer = setInterval(() => {
    relayPendingOutboxEvents(db, queue).catch((error) => {
      logger.error({ error }, 'outbox relay poll failed');
    });
    relayPendingEmailOutbox(db, emailQueue).catch((error) => {
      logger.error({ error }, 'email outbox relay poll failed');
    });
  }, POLL_INTERVAL_MS);

  logger.info({ pollIntervalMs: POLL_INTERVAL_MS }, 'worker started');

  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('worker shutting down — draining in-flight jobs');
    clearInterval(pollTimer);
    await worker.close();
    await emailWorker.close();
    await queue.close();
    await emailQueue.close();
    connection.disconnect();
    publisherConnection.disconnect();
    process.exit(0);
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((error) => {
  logger.error({ error }, 'worker failed to start');
  process.exitCode = 1;
});
