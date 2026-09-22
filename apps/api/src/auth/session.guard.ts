import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IdentityService } from '../identity/identity.service.js';
import { isMfaElevated } from './mfa-elevation.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { getRequestSession } from './session.js';

/**
 * Guard global (negar por padrão — ver AuthModule). Popula
 * request.authContext a partir do banco a cada requisição; nunca aceita
 * papel/permissão vindo do cliente (seção 5.3A).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identityService: IdentityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();

    const session = await getRequestSession(request);
    if (!session) {
      throw new UnauthorizedException();
    }

    request.betterAuthSession = session;
    request.authContext = await this.identityService.getAuthContext(
      session.user.id,
      isMfaElevated(request),
    );

    return true;
  }
}
