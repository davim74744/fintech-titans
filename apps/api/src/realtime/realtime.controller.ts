import { randomUUID } from 'node:crypto';
import { schema, withRequestContext } from '@fintech-titans/db';
import { authorize } from '@fintech-titans/domain';
import {
  BadRequestException,
  Controller,
  type MessageEvent,
  Req,
  Sse,
  SseSignal,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { concat, Observable, of, Subject } from 'rxjs';
import { RequireAction } from '../auth/require-action.decorator.js';
import { db } from '../db.js';
import { IdentityService } from '../identity/identity.service.js';
import { RealtimeRegistryService } from './realtime-registry.service.js';

const HEARTBEAT_INTERVAL_MS = Number(process.env.REALTIME_HEARTBEAT_INTERVAL_MS ?? 15_000);

interface EventsQuery {
  context?: string;
  organizationId?: string;
}

function parseQuery(request: FastifyRequest): {
  context: 'store' | 'platform';
  organizationId: string | null;
} {
  const query = request.query as EventsQuery;
  const context = query.context === 'platform' ? 'platform' : 'store';
  const organizationId = context === 'store' ? (query.organizationId ?? null) : null;
  if (context === 'store' && !organizationId) {
    throw new BadRequestException('organizationId é obrigatório para context=store');
  }
  return { context, organizationId };
}

/**
 * Stream único por aba (T09A, seção 6.1: "uma conexão por aba/aplicação,
 * multiplexando eventos autorizados"). `/api/internal/events?context=store`
 * pra área da loja, `?context=platform` pra admin — mesmo endpoint, mesmo
 * cookie de sessão do painel; trocar `context` na URL não concede
 * privilégio nenhum (`PermissionGuard` roda antes do handler, com a MESMA
 * `authorize()` que protege o resto da API).
 */
@Controller('internal')
export class RealtimeController {
  constructor(
    private readonly registry: RealtimeRegistryService,
    private readonly identityService: IdentityService,
  ) {}

  @Sse('events')
  @RequireAction((request) => {
    const { context, organizationId } = parseQuery(request);
    return context === 'platform'
      ? { kind: 'platform:read' }
      : { kind: 'org:read', organizationId: organizationId ?? '' };
  })
  async events(
    @Req() request: FastifyRequest,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    if (!request.authContext) throw new UnauthorizedException();
    const { context, organizationId } = parseQuery(request);
    const userId = request.authContext.userId;

    if (signal.aborted) return new Observable<MessageEvent>((subscriber) => subscriber.complete());

    const subject = new Subject<MessageEvent>();
    const connection = {
      id: randomUUID(),
      userId,
      organizationId,
      context,
      subject,
      lastSequence: 0n,
    };
    this.registry.register(connection);

    const heartbeat = setInterval(() => this.tick(connection), HEARTBEAT_INTERVAL_MS);

    const cleanup = () => {
      clearInterval(heartbeat);
      this.registry.unregister(connection.id);
    };
    signal.addEventListener('abort', cleanup, { once: true });
    subject.subscribe({ complete: cleanup, error: cleanup });

    // Seção 6.1: "ao conectar/reconectar, servidor envia sync.required;
    // cliente assina antes de buscar snapshots". `concat` (não
    // `queueMicrotask` + `subject.next`) é o que garante isto de verdade: um
    // `Subject` não guarda emissões pra quem assina depois — se o
    // `sync.required` fosse mandado antes do Nest terminar de assinar o
    // Observable devolvido (o que acontece de fato, é assíncrono), ele se
    // perderia silenciosamente. `concat(of(...), subject)` só assina o
    // `subject` depois que o primeiro Observable (síncrono) já emitiu e
    // completou — a ordem fica garantida independente de timing.
    return concat(
      of<MessageEvent>({ type: 'sync.required', data: JSON.stringify({}) }),
      subject.asObservable(),
    );
  }

  /** Reautoriza, reconcilia por revisão e manda heartbeat — um só tick cobre os três (seção 6.1). */
  private async tick(connection: {
    userId: string;
    organizationId: string | null;
    context: 'store' | 'platform';
    subject: Subject<MessageEvent>;
    lastSequence: bigint;
  }): Promise<void> {
    try {
      const ctx = await this.identityService.getAuthContext(connection.userId, false);
      const stillAuthorized =
        connection.context === 'platform'
          ? authorize(ctx, { kind: 'platform:read' })
          : authorize(ctx, { kind: 'org:read', organizationId: connection.organizationId ?? '' });

      if (!stillAuthorized) {
        connection.subject.complete();
        return;
      }

      if (connection.context === 'store' && connection.organizationId) {
        const maxSequence = await this.getMaxSequence(connection.userId, connection.organizationId);
        if (maxSequence > connection.lastSequence) {
          connection.subject.next({ type: 'sync.required', data: JSON.stringify({}) });
          connection.lastSequence = maxSequence;
        }
      }

      connection.subject.next({
        type: 'heartbeat',
        data: JSON.stringify({ at: new Date().toISOString() }),
      });
    } catch {
      // Falha ao reautorizar/reconciliar não deve matar a conexão por si só
      // (ex.: soluço passageiro de banco) — só pula este tick; o próximo
      // heartbeat tenta de novo.
    }
  }

  private async getMaxSequence(userId: string, organizationId: string): Promise<bigint> {
    const [row] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx
        .select({ max: sql<string>`coalesce(max(${schema.outboxEvents.sequence}), 0)` })
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.organizationId, organizationId)),
    );
    return BigInt(row?.max ?? 0);
  }
}
