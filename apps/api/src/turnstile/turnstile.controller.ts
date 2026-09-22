import { Body, Controller, Patch, Req, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { RequireAction } from '../auth/require-action.decorator.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { type UpdateTurnstileSettingsInput, updateTurnstileSettingsSchema } from './dto.js';
import { TurnstileSettingsService } from './turnstile-settings.service.js';

/**
 * Leitura pública fica em `GET /api/public-config` (public-config/, agrega
 * várias configs públicas do site numa chamada só, não uma rota por
 * feature — ver public-config.controller.ts). Aqui só a escrita, que
 * continua por feature: cada admin edita uma coisa de cada vez, não faz
 * sentido unificar isso. Só liga/desliga, escolhe modo e define a site key
 * (pública, segura de expor) — a secret key nunca passa por aqui, fica em
 * `TURNSTILE_SECRET_KEY` no ambiente do deploy.
 */
@Controller('turnstile-config')
export class TurnstileController {
  constructor(private readonly settings: TurnstileSettingsService) {}

  @Patch()
  @RequireAction(() => ({ kind: 'platform:manage_security_settings' }))
  async updateConfig(
    @Req() request: FastifyRequest,
    @Body(new ZodPipe(updateTurnstileSettingsSchema)) body: UpdateTurnstileSettingsInput,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.settings.updateConfig(request.authContext.userId, body);
  }
}
