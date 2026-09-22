import { schema, withRequestContext } from '@fintech-titans/db';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';

/**
 * Nomes reais do Cloudflare ("Managed"/"Invisible" — eles também têm um
 * terceiro tipo, "Non-interactive", que não oferecemos aqui). Ver o
 * comentário em packages/db/src/schema/settings.ts: isto é só um rótulo,
 * não controla comportamento nenhum via JS — o modo de verdade fica preso
 * à site key, decidido no dashboard do Cloudflare ao criar o widget.
 */
export type TurnstileMode = 'managed' | 'invisible';

export interface TurnstilePublicConfig {
  enabled: boolean;
  mode: TurnstileMode | null;
  siteKey: string | null;
}

/**
 * Sem `withRequestContext` de propósito — igual à política de RLS da
 * tabela (`turnstile_settings_public_read`, `using: true`): esta leitura
 * precisa funcionar pra quem ainda não tem sessão nenhuma (tela de login e
 * o pre-check em register-auth-routes.ts), não só pra usuário autenticado.
 */
export async function readTurnstileSettings(): Promise<TurnstilePublicConfig> {
  const [row] = await db
    .select()
    .from(schema.turnstileSettings)
    .where(eq(schema.turnstileSettings.id, 'default'));
  if (!row) return { enabled: false, mode: null, siteKey: null };
  return { enabled: row.enabled, mode: row.mode, siteKey: row.siteKey };
}

export async function writeTurnstileSettings(
  actingUserId: string,
  input: TurnstilePublicConfig,
): Promise<TurnstilePublicConfig> {
  const [row] = await withRequestContext(db, { userId: actingUserId, platformStaff: true }, (tx) =>
    tx
      .insert(schema.turnstileSettings)
      .values({ id: 'default', ...input, updatedBy: actingUserId })
      .onConflictDoUpdate({
        target: schema.turnstileSettings.id,
        set: { ...input, updatedBy: actingUserId, updatedAt: new Date() },
      })
      .returning(),
  );
  if (!row) throw new Error('failed to write turnstile settings');
  return { enabled: row.enabled, mode: row.mode, siteKey: row.siteKey };
}
