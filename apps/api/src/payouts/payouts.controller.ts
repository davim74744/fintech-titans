import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { RequireAction } from '../auth/require-action.decorator.js';
import { ZodPipe } from '../common/zod-pipe.js';
import {
  type CreateBeneficiaryInput,
  type CreateReservationInput,
  createBeneficiarySchema,
  createReservationSchema,
} from './dto.js';
import { PayoutsService } from './payouts.service.js';

function requireIdempotencyKey(headers: Record<string, unknown>): string {
  const key = headers['idempotency-key'];
  if (typeof key !== 'string' || key.trim().length === 0) {
    throw new BadRequestException('header Idempotency-Key é obrigatório');
  }
  return key;
}

/**
 * Ações financeiras sensíveis (seção 12 do plano): reservar/cancelar saque
 * exigem owner/finance da organização E elevação recente por MFA — mesmo
 * `/api/platform/elevate` do T04, que já marca a sessão inteira (o cookie
 * não é específico de plataforma). Sem envio PIX-out aqui (T08, "Limites").
 */
@Controller('organizations/:organizationId/payouts')
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Post('beneficiaries')
  @RequireAction((request) => ({
    kind: 'org:manage_team',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async createBeneficiary(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Body(new ZodPipe(createBeneficiarySchema)) body: CreateBeneficiaryInput,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.payouts.createBeneficiary(request.authContext.userId, organizationId, body);
  }

  @Post('reservations')
  @RequireAction((request) => ({
    kind: 'payout:reserve',
    organizationId: (request.params as { organizationId: string }).organizationId,
    requiresRecentMfa: true,
  }))
  async createReservation(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Body(new ZodPipe(createReservationSchema)) body: CreateReservationInput,
    @Headers() headers: Record<string, unknown>,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    const idempotencyKey = requireIdempotencyKey(headers);
    return this.payouts.createReservation(
      request.authContext.userId,
      organizationId,
      body,
      idempotencyKey,
    );
  }

  @Get('reservations/:id')
  @RequireAction((request) => ({
    kind: 'payout:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async getReservation(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.payouts.getReservation(request.authContext.userId, organizationId, id);
  }

  @Delete('reservations/:id')
  @RequireAction((request) => ({
    kind: 'payout:cancel',
    organizationId: (request.params as { organizationId: string }).organizationId,
    requiresRecentMfa: true,
  }))
  async cancelReservation(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
    @Headers() headers: Record<string, unknown>,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    const idempotencyKey = requireIdempotencyKey(headers);
    return this.payouts.cancelReservation(
      request.authContext.userId,
      organizationId,
      id,
      idempotencyKey,
    );
  }
}
