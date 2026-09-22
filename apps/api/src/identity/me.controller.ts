import { Controller, Get, Req, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

/**
 * Dados para o shell do painel único decidir o que mostrar (seção 5.3A):
 * memberships de organização, grants de loja e papéis de plataforma ativos
 * do usuário atual. O frontend NUNCA decide autorização a partir disto —
 * cada API repete a checagem (ver PermissionGuard).
 */
@Controller('me')
export class MeController {
  @Get()
  get(@Req() request: FastifyRequest) {
    if (!request.betterAuthSession || !request.authContext) throw new UnauthorizedException();

    return {
      user: {
        id: request.betterAuthSession.user.id,
        email: request.betterAuthSession.user.email,
        name: request.betterAuthSession.user.name,
        twoFactorEnabled: request.betterAuthSession.user.twoFactorEnabled ?? false,
      },
      orgMemberships: request.authContext.orgMemberships,
      storeGrants: request.authContext.storeGrants,
      platformAssignments: request.authContext.platformAssignments,
      mfaVerifiedRecently: request.authContext.mfaVerifiedRecently,
    };
  }
}
