import type { OrgRole } from '../identity/roles.js';

/**
 * Central de notificações (T19, seção 6). Mapeamento puro
 * `event_type` do outbox → categoria/destinatários/título — sem I/O, só
 * regra. Quem materializa (busca membros de verdade, grava linhas) é
 * `packages/db/src/notifications/create-notifications-for-event.ts`; quem
 * chama isto é `apps/worker` a cada evento de outbox entregue.
 */

export const NOTIFICATION_CATEGORIES = [
  'sale',
  'payout',
  'security',
  'partner_outage',
  'divergence',
  'export_ready',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationRule {
  category: NotificationCategory;
  /** Papéis de organização autorizados a receber — mesmo escopo de `payout:read` etc. (packages/domain/src/identity/permissions.ts). */
  roles: readonly OrgRole[];
  title: (payload: Record<string, unknown>) => string;
}

/**
 * Só os dois tipos de outbox que existem de fato hoje (T08: `payout.reserved`/
 * `payout.cancelled`). Cresce por tarefa conforme o produtor existir — seção
 * 6 lista `sale`/`security`/`partner_outage`/`divergence`/`export_ready`
 * como categorias do produto, mas sem um evento real ainda seria regra
 * especulativa (T13+ produz vendas, T-futuro produz os demais).
 */
const NOTIFICATION_RULES: Record<string, NotificationRule> = {
  'payout.reserved': {
    category: 'payout',
    roles: ['owner', 'finance'],
    title: () => 'Saque reservado',
  },
  'payout.cancelled': {
    category: 'payout',
    roles: ['owner', 'finance'],
    title: () => 'Saque cancelado',
  },
};

export function notificationRuleFor(outboxEventType: string): NotificationRule | undefined {
  return NOTIFICATION_RULES[outboxEventType];
}

/**
 * Categorias com e-mail obrigatório por política do produto (seção 6:
 * "segurança crítica... canal obrigatório"), não por preferência do usuário
 * — `notification_preferences.emailEnabled=false` não suprime estas.
 */
export const MANDATORY_EMAIL_CATEGORIES: readonly NotificationCategory[] = ['security'];
