import type { MessageEvent } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import type { Subject } from 'rxjs';

export interface RealtimeConnection {
  id: string;
  userId: string;
  /** `null` só no contexto `platform` — não há organização única a filtrar. */
  organizationId: string | null;
  context: 'store' | 'platform';
  subject: Subject<MessageEvent>;
  /** Maior `sequence` de outbox já encaminhada nesta conexão — base da reconciliação (T09A, seção 6.1). */
  lastSequence: bigint;
}

/**
 * Registro em memória das conexões SSE ABERTAS NESTA INSTÂNCIA (T09A, seção
 * 6.1: "cada instância API tem subscriber separado... distribui aos streams
 * locais autorizados"). Não é compartilhado entre réplicas — cada processo
 * só sabe das próprias conexões; é o Redis Pub/Sub (`RealtimeSubscriberService`)
 * que faz o fan-out entre réplicas.
 */
@Injectable()
export class RealtimeRegistryService {
  private readonly connections = new Map<string, RealtimeConnection>();

  register(connection: RealtimeConnection): void {
    this.connections.set(connection.id, connection);
  }

  unregister(id: string): void {
    this.connections.delete(id);
  }

  forOrganization(organizationId: string): RealtimeConnection[] {
    return [...this.connections.values()].filter(
      (c) => c.context === 'store' && c.organizationId === organizationId,
    );
  }

  all(): RealtimeConnection[] {
    return [...this.connections.values()];
  }

  size(): number {
    return this.connections.size;
  }
}
