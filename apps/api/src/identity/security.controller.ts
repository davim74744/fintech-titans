import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { auth } from '../auth/auth-config.js';
import { setElevatedCookie } from '../auth/mfa-elevation.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { type ElevateSecurityInput, elevateSecuritySchema } from './security-dto.js';
import { recordSecurityEvent } from './security-events.js';

/**
 * "Recentemente reautenticado" (PK-LOGIN-04, docs/passkey-login.md seção 5)
 * — mesmo conceito e mesmo cookie que `/api/platform/elevate`
 * (mfa-elevation.ts): "recentemente reautenticado" é UM conceito só,
 * reaproveitado em toda ação sensível, não um mecanismo por feature.
 *
 * A diferença é a prova aceita: `/platform/elevate` sempre exige TOTP
 * (papéis de plataforma são obrigados a ter 2FA ligado — ver comentário em
 * platform.controller.ts). Contas comuns podem nunca ter ativado TOTP, então
 * aqui a prova é escolhida pelo estado real da conta
 * (`user.twoFactorEnabled`), nunca pelo que o cliente diz que quer mandar —
 * senão bastaria omitir o código pra cair no caminho mais fraco.
 *
 * `auth.api.verifyPassword` é servidor-only no Better Auth (não vira rota
 * REST pública) — exatamente o que precisamos: confirmar a senha da sessão
 * atual sem criar uma sessão nova nem expor mais um endpoint de login.
 */
@Controller('security')
export class SecurityController {
  @Post('elevate')
  async elevate(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body(new ZodPipe(elevateSecuritySchema)) body: ElevateSecurityInput,
  ) {
    if (!request.betterAuthSession) throw new UnauthorizedException();
    const user = request.betterAuthSession.user;
    // Item 7/8 da auditoria de segurança do login: registrar tentativa de
    // elevação (sucesso e falha) — sinal direto de conta sob ataque (várias
    // falhas seguidas) ou de uso legítimo antes de ação sensível.
    const eventMeta = { ipAddress: request.ip, userAgent: request.headers['user-agent'] };

    if (user.twoFactorEnabled) {
      if (!body.code) throw new BadRequestException('Código de 6 dígitos obrigatório.');
      // Achado real (documentado em platform.controller.ts): chamar
      // auth.api.xxx() direto no servidor descarta qualquer Set-Cookie que
      // o endpoint gere internamente (aqui, a rotação de sessão do
      // verifyTOTP) a menos que se passe `returnHeaders: true` e repasse
      // esses headers pra resposta real.
      let verifyResult: { headers: Headers };
      try {
        verifyResult = (await auth.api.verifyTOTP({
          body: { code: body.code },
          headers: fromNodeHeaders(request.raw.headers),
          returnHeaders: true,
        })) as unknown as { headers: Headers };
      } catch {
        await recordSecurityEvent(user.id, 'elevation_failed', eventMeta);
        throw new BadRequestException('Código inválido.');
      }
      for (const cookie of verifyResult.headers.getSetCookie()) {
        reply.header('set-cookie', cookie);
      }
    } else {
      if (!body.password) throw new BadRequestException('Senha obrigatória.');
      try {
        await auth.api.verifyPassword({
          body: { password: body.password },
          headers: fromNodeHeaders(request.raw.headers),
        });
      } catch {
        await recordSecurityEvent(user.id, 'elevation_failed', eventMeta);
        throw new BadRequestException('Senha incorreta.');
      }
    }

    await recordSecurityEvent(user.id, 'elevation_succeeded', eventMeta);
    setElevatedCookie(reply);
    return { elevated: true };
  }
}
