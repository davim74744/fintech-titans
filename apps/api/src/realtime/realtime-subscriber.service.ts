import {
  REALTIME_PUBSUB_CHANNEL,
  type RealtimePubSubMessage,
  toPublicEventType,
  toSseEventData,
} from '@fintech-titans/contracts';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { RealtimeRegistryService } from './realtime-registry.service.js';

/**
 * Assina o Pub/Sub e encaminha só pras conexões LOCAIS autorizadas (T09A,
 * seção 6.1). Uma conexão Redis dedicada — uma vez em modo subscribe, o
 * ioredis não aceita mais comandos normais nela.
 *
 * Pub/Sub é at-most-once (seção 6.1): se esta instância ficar
 * desconectada do Redis por qualquer motivo, mensagens publicadas nesse
 * intervalo se perdem — por isso, ao RECONECTAR (`ready`, que também dispara
 * na primeira conexão), avisamos TODAS as conexões locais com
 * `sync.required`: não sabemos se perdemos algo, então assumimos que sim.
 */
@Injectable()
export class RealtimeSubscriberService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeSubscriberService.name);
  private subscriber?: Redis;

  constructor(private readonly registry: RealtimeRegistryService) {}

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) throw new Error('REDIS_URL não definida');

    this.subscriber = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.subscriber.on('message', (channel, raw) => {
      if (channel === REALTIME_PUBSUB_CHANNEL) this.handleMessage(raw);
    });
    this.subscriber.on('ready', () => this.broadcastSyncRequired());
    this.subscriber.on('error', (error) => this.logger.error(error, 'redis subscriber error'));

    await this.subscriber.subscribe(REALTIME_PUBSUB_CHANNEL);
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit();
  }

  private handleMessage(raw: string): void {
    let message: RealtimePubSubMessage;
    try {
      message = JSON.parse(raw);
    } catch {
      this.logger.warn('discarding malformed realtime pub/sub message');
      return;
    }

    const data = toSseEventData(message);
    const eventType = toPublicEventType(message.outboxEventType);
    const sequence = BigInt(message.sequence);

    for (const connection of this.registry.forOrganization(message.organizationId)) {
      connection.subject.next({
        id: message.sequence,
        type: eventType,
        data: JSON.stringify(data),
      });
      if (sequence > connection.lastSequence) connection.lastSequence = sequence;
    }
  }

  private broadcastSyncRequired(): void {
    for (const connection of this.registry.all()) {
      connection.subject.next({ type: 'sync.required', data: JSON.stringify({}) });
    }
  }
}
