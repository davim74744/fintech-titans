import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { auth } from '../auth/auth-config.js';
import { setElevatedCookie } from '../auth/mfa-elevation.js';
import { RequireAction } from '../auth/require-action.decorator.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { recordSecurityEvent } from '../identity/security-events.js';
import { type ElevateInput, elevateSchema, type GrantRoleInput, grantRoleSchema } from './dto.js';
import { PlatformService } from './platform.service.js';

/**
 * Papéis de plataforma (seção 5.3A). "Elevar" é reautenticação por TOTP na
 * mesma experiência — não um segundo painel — e marca a sessão elevada por
 * uma janela curta (mfa-elevation.ts). grant/revoke exigem platform_admin E
 * elevação recente (checado no PermissionGuard via authorize()).
 */
@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Post('elevate')
  async elevate(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body(new ZodPipe(elevateSchema)) body: ElevateInput,
  ) {
    if (!request.betterAuthSession) throw new UnauthorizedException();
    const userId = request.betterAuthSession.user.id;
    // Item 7/8 da auditoria de segurança do login: registrar tentativa de
    // elevação (sucesso e falha), mesmo racional de security.controller.ts.
    const eventMeta = { ipAddress: request.ip, userAgent: request.headers['user-agent'] };

    // Não checamos user.twoFactorEnabled aqui: o Better Auth só marca essa
    // flag como true DEPOIS da primeira verificação bem-sucedida — checar
    // antes bloquearia a própria confirmação inicial do TOTP. O próprio
    // verifyTOTP já rejeita quando não há segredo configurado.
    //
    // Achado real (T04, contra Postgres via Testcontainers): chamar
    // auth.api.xxx() direto no servidor DESCARTA qualquer Set-Cookie que o
    // endpoint gere internamente (ex.: rotação de sessão), a menos que se
    // passe `returnHeaders: true` e repasse esses headers pra resposta real.
    // Sem isso, verifyTOTP rotacionava a sessão nos bastidores, o cliente
    // continuava com o token antigo (já apagado no banco), e toda chamada
    // seguinte — incluindo /me — voltava 401 mesmo com assinatura válida.
    // O tipo de retorno declarado de verifyTOTP não modela a mudança de
    // forma que `returnHeaders: true` causa em runtime (limitação dos tipos
    // do better-call, não nossa) — `{ headers, response }` é o formato real,
    // confirmado lendo o código-fonte do pacote.
    let verifyResult: { headers: Headers };
    try {
      verifyResult = (await auth.api.verifyTOTP({
        body: { code: body.code },
        headers: fromNodeHeaders(request.raw.headers),
        returnHeaders: true,
      })) as unknown as { headers: Headers };
    } catch {
      await recordSecurityEvent(userId, 'elevation_failed', eventMeta);
      throw new BadRequestException('invalid code');
    }

    for (const cookie of verifyResult.headers.getSetCookie()) {
      reply.header('set-cookie', cookie);
    }

    await recordSecurityEvent(userId, 'elevation_succeeded', eventMeta);
    setElevatedCookie(reply);
    return { elevated: true };
  }

  @Get('role-assignments')
  @RequireAction(() => ({ kind: 'platform:read' }))
  async list(@Req() request: FastifyRequest) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.platform.listAssignments(request.authContext.userId);
  }

  @Post('role-assignments')
  @RequireAction(() => ({ kind: 'platform:grant_role', requiresRecentMfa: true }))
  async grant(
    @Req() request: FastifyRequest,
    @Body(new ZodPipe(grantRoleSchema)) body: GrantRoleInput,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.platform.grantRole(request.authContext.userId, body.userId, body.role);
  }

  @Delete('role-assignments/:id')
  @RequireAction(() => ({ kind: 'platform:revoke_role', requiresRecentMfa: true }))
  async revoke(@Req() request: FastifyRequest, @Param('id') id: string) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.platform.revokeRole(request.authContext.userId, id);
  }
}
