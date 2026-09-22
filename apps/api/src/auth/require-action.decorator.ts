import type { Action } from '@fintech-titans/domain';
import { SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export const ACTION_KEY = 'requireAction';

/** Declara qual ação (packages/domain/src/identity/permissions.ts) uma rota exige. */
export const RequireAction = (factory: (request: FastifyRequest) => Action) =>
  SetMetadata(ACTION_KEY, factory);
