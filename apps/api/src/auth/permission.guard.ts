import type { Action } from '@fintech-titans/domain';
import { authorize } from '@fintech-titans/domain';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { ACTION_KEY } from './require-action.decorator.js';

/**
 * Roda depois do SessionGuard (ordem de registro em app.module.ts). Ocultar
 * botão no painel não autoriza operação — esta é a checagem real, sempre no
 * servidor (seção 12).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const factory = this.reflector.getAllAndOverride<
      ((request: FastifyRequest) => Action) | undefined
    >(ACTION_KEY, [context.getHandler(), context.getClass()]);
    if (!factory) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.authContext) throw new UnauthorizedException();

    const action = factory(request);
    if (!authorize(request.authContext, action)) throw new ForbiddenException();

    return true;
  }
}
