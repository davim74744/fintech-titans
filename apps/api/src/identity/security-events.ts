import { schema, withRequestContext } from '@fintech-titans/db';
import { db } from '../db.js';

/**
 * Escrita da auditoria de eventos sensíveis (item 7/8 da auditoria de
 * segurança do login; ver comentário completo em
 * packages/db/src/schema/identity.ts junto de `securityEvents`). Sempre
 * roda com `platformStaff: false` — o próprio dono do evento sempre pode
 * gravar sobre si mesmo (política RLS `security_events_insert_self_or_staff`
 * exige exatamente isso), não precisa saber de antemão se é staff.
 */
export type SecurityEventType = 'session_created' | 'elevation_succeeded' | 'elevation_failed';

export async function recordSecurityEvent(
  userId: string,
  type: SecurityEventType,
  options?: {
    metadata?: Record<string, unknown> | undefined;
    ipAddress?: string | undefined;
    userAgent?: string | undefined;
  },
) {
  await withRequestContext(db, { userId, platformStaff: false }, (tx) =>
    tx.insert(schema.securityEvents).values({
      userId,
      type,
      metadata: options?.metadata,
      ipAddress: options?.ipAddress,
      userAgent: options?.userAgent,
    }),
  );
}
