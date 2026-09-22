import { Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { RequireAction } from '../auth/require-action.decorator.js';
import { NotificationsService } from './notifications.service.js';

/**
 * `org:read` (mesma ação usada por payouts) — qualquer membro que pode ler
 * dados operacionais da organização pode abrir a própria central de
 * notificações; o que ele efetivamente VÊ é limitado por ser destinatário
 * ou não de cada notificação (ver NotificationsService).
 */
@Controller('organizations/:organizationId/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequireAction((request) => ({
    kind: 'org:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async list(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Query('cursor') cursor?: string,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.notifications.list(request.authContext.userId, organizationId, cursor);
  }

  @Get('unread-count')
  @RequireAction((request) => ({
    kind: 'org:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async unreadCount(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.notifications.unreadCount(request.authContext.userId, organizationId);
  }

  @Post(':id/read')
  @RequireAction((request) => ({
    kind: 'org:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async markRead(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.notifications.markRead(request.authContext.userId, organizationId, id);
  }
}
