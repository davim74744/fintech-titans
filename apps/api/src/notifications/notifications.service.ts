import {
  getUnreadNotificationCount,
  listNotificationsForUser,
  markNotificationRead,
  withRequestContext,
} from '@fintech-titans/db';
import { Injectable, NotFoundException } from '@nestjs/common';
import { db } from '../db.js';

/**
 * Central de notificações (T19, seção 6). Sem `organizationId` fixo no
 * WHERE de tenant além do já garantido por RLS — quem chama já passou por
 * `org:read` na rota (`NotificationsController`), então `userId` é a real
 * fronteira de "quais notificações são minhas" (uma organização pode ter
 * notificações endereçadas só a owner/finance; um developer autorizado a ler
 * a org simplesmente não é destinatário de nada nesse caso).
 */
@Injectable()
export class NotificationsService {
  async list(userId: string, organizationId: string, cursor?: string) {
    return withRequestContext(db, { userId, organizationId }, (tx) =>
      listNotificationsForUser(
        tx,
        cursor ? { organizationId, userId, cursor } : { organizationId, userId },
      ),
    );
  }

  async unreadCount(userId: string, organizationId: string) {
    const count = await withRequestContext(db, { userId, organizationId }, (tx) =>
      getUnreadNotificationCount(tx, { organizationId, userId }),
    );
    return { unreadCount: count };
  }

  async markRead(userId: string, organizationId: string, notificationId: string) {
    const result = await withRequestContext(db, { userId, organizationId }, (tx) =>
      markNotificationRead(tx, { organizationId, userId, notificationId }),
    );
    if (!result) throw new NotFoundException('notificação não encontrada');
    return result;
  }
}
