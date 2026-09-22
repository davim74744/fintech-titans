import { randomUUID } from 'node:crypto';
import {
  enqueueOutboxEvent,
  InsufficientFundsError,
  releaseFunds,
  reserveFunds,
  schema,
  withRequestContext,
} from '@fintech-titans/db';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { db } from '../db.js';
import {
  IdempotencyKeyReusedError,
  IdempotencyService,
  isUniqueViolation,
} from '../idempotency/idempotency.service.js';
import type { CreateBeneficiaryInput, CreateReservationInput } from './dto.js';
import { ensurePayoutAccounts } from './ledger-accounts.js';

export interface PayoutIntentDto {
  id: string;
  beneficiaryId: string;
  amountCents: string;
  status: 'reserved' | 'cancelled';
  createdAt: string;
}

function toDto(intent: typeof schema.payoutIntents.$inferSelect): PayoutIntentDto {
  return {
    id: intent.id,
    beneficiaryId: intent.beneficiaryId,
    amountCents: intent.amountCents.toString(),
    status: intent.status,
    createdAt: intent.createdAt.toISOString(),
  };
}

/**
 * Reserva de saque e idempotência (T08, seção 10.3 — passos 1 a 3; sem
 * envio PIX-out, ver "Limites" da tarefa). `Idempotency-Key` é obrigatória
 * pra reservar/cancelar — ações financeiras não têm caminho "sem chave".
 */
@Injectable()
export class PayoutsService {
  constructor(private readonly idempotency: IdempotencyService) {}

  async createBeneficiary(userId: string, organizationId: string, input: CreateBeneficiaryInput) {
    const [beneficiary] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx
        .insert(schema.beneficiaries)
        .values({ organizationId, name: input.name, pixKey: input.pixKey })
        .returning(),
    );
    if (!beneficiary) throw new Error('failed to create beneficiary');
    return beneficiary;
  }

  async createReservation(
    userId: string,
    organizationId: string,
    input: CreateReservationInput,
    idempotencyKey: string,
  ): Promise<PayoutIntentDto & { replayed: boolean }> {
    try {
      const { result, replayed } = await withRequestContext(
        db,
        { userId, organizationId },
        async (tx) => {
          const payload = {
            beneficiaryId: input.beneficiaryId,
            amountCents: input.amountCents.toString(),
          };
          return this.idempotency.run(
            tx,
            { organizationId, scope: 'payout:reserve', key: idempotencyKey, payload },
            async () => {
              const [beneficiary] = await tx
                .select()
                .from(schema.beneficiaries)
                .where(
                  and(
                    eq(schema.beneficiaries.id, input.beneficiaryId),
                    eq(schema.beneficiaries.organizationId, organizationId),
                  ),
                );
              if (!beneficiary) throw new NotFoundException('favorecido não encontrado');
              if (beneficiary.status !== 'active') {
                throw new UnprocessableEntityException('favorecido bloqueado');
              }

              const { availableAccountId, reservedAccountId } = await ensurePayoutAccounts(
                tx,
                organizationId,
              );

              const journal = await reserveFunds(tx, {
                organizationId,
                availableAccountId,
                reservedAccountId,
                amountCents: input.amountCents,
                sourceEventId: `payout:${randomUUID()}:reserved`,
              });

              const [intent] = await tx
                .insert(schema.payoutIntents)
                .values({
                  organizationId,
                  beneficiaryId: input.beneficiaryId,
                  amountCents: input.amountCents,
                  reservationJournalId: journal.id,
                })
                .returning();
              if (!intent) throw new Error('failed to create payout intent');

              await tx.insert(schema.fundHolds).values({
                organizationId,
                accountId: reservedAccountId,
                amountCents: input.amountCents,
                payoutIntentId: intent.id,
              });

              // Mesma transação do fato de negócio (T09, seção 10.4) — o
              // relay de apps/worker lê essa linha depois, num processo
              // separado; nada de publicar síncrono aqui.
              await enqueueOutboxEvent(tx, {
                organizationId,
                eventType: 'payout.reserved',
                resourceType: 'payout_intent',
                resourceId: intent.id,
                payload: { payoutIntentId: intent.id, beneficiaryId: intent.beneficiaryId },
              });

              return toDto(intent) as unknown as Record<string, unknown>;
            },
          );
        },
      );

      return { ...(result as unknown as PayoutIntentDto), replayed };
    } catch (error) {
      if (error instanceof IdempotencyKeyReusedError) throw new ConflictException(error.message);
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'requisição concorrente com a mesma Idempotency-Key ainda em andamento — tente de novo',
        );
      }
      if (error instanceof InsufficientFundsError)
        throw new UnprocessableEntityException(error.message);
      throw error;
    }
  }

  async getReservation(userId: string, organizationId: string, id: string) {
    const [intent] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx
        .select()
        .from(schema.payoutIntents)
        .where(
          and(
            eq(schema.payoutIntents.id, id),
            eq(schema.payoutIntents.organizationId, organizationId),
          ),
        ),
    );
    if (!intent) throw new NotFoundException();
    return toDto(intent);
  }

  async cancelReservation(
    userId: string,
    organizationId: string,
    id: string,
    idempotencyKey: string,
  ) {
    try {
      const { result, replayed } = await withRequestContext(
        db,
        { userId, organizationId },
        async (tx) => {
          const payload = { payoutIntentId: id };
          return this.idempotency.run(
            tx,
            { organizationId, scope: 'payout:cancel', key: idempotencyKey, payload },
            async () => {
              const [intent] = await tx
                .select()
                .from(schema.payoutIntents)
                .where(
                  and(
                    eq(schema.payoutIntents.id, id),
                    eq(schema.payoutIntents.organizationId, organizationId),
                  ),
                );
              if (!intent) throw new NotFoundException('reserva não encontrada');
              if (intent.status !== 'reserved') {
                throw new BadRequestException(
                  `reserva já está ${intent.status}, não pode cancelar de novo`,
                );
              }

              const { availableAccountId, reservedAccountId } = await ensurePayoutAccounts(
                tx,
                organizationId,
              );

              const journal = await releaseFunds(tx, {
                organizationId,
                availableAccountId,
                reservedAccountId,
                amountCents: intent.amountCents,
                sourceEventId: `payout:${intent.id}:cancelled`,
              });

              const [updated] = await tx
                .update(schema.payoutIntents)
                .set({
                  status: 'cancelled',
                  cancellationJournalId: journal.id,
                  cancelledAt: new Date(),
                })
                .where(eq(schema.payoutIntents.id, id))
                .returning();
              if (!updated) throw new Error('failed to cancel payout intent');

              await tx
                .update(schema.fundHolds)
                .set({ status: 'released', releasedAt: new Date() })
                .where(
                  and(
                    eq(schema.fundHolds.payoutIntentId, id),
                    eq(schema.fundHolds.status, 'active'),
                  ),
                );

              await enqueueOutboxEvent(tx, {
                organizationId,
                eventType: 'payout.cancelled',
                resourceType: 'payout_intent',
                resourceId: updated.id,
                payload: { payoutIntentId: updated.id },
              });

              return toDto(updated) as unknown as Record<string, unknown>;
            },
          );
        },
      );

      return { ...(result as unknown as PayoutIntentDto), replayed };
    } catch (error) {
      if (error instanceof IdempotencyKeyReusedError) throw new ConflictException(error.message);
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'requisição concorrente com a mesma Idempotency-Key ainda em andamento — tente de novo',
        );
      }
      throw error;
    }
  }
}
