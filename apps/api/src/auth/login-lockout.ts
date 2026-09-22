import { schema } from '@fintech-titans/db';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';

/**
 * Lockout por conta no login por senha (auditoria de segurança do login,
 * item 8/8). Ver comentário completo em packages/db/src/schema/identity.ts
 * junto de `loginLockouts` — cobre a lacuna do rate limit do Better Auth
 * (só por IP) pra um ataque distribuído contra a mesma conta.
 */
const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function checkLoginLockout(
  email: string,
): Promise<{ locked: boolean; retryAfterSeconds?: number }> {
  const normalized = normalizeEmail(email);
  const [row] = await db
    .select()
    .from(schema.loginLockouts)
    .where(eq(schema.loginLockouts.email, normalized));
  if (row?.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((row.lockedUntil.getTime() - Date.now()) / 1000),
    };
  }
  return { locked: false };
}

export async function recordLoginOutcome(email: string, success: boolean): Promise<void> {
  const normalized = normalizeEmail(email);
  const [existing] = await db
    .select()
    .from(schema.loginLockouts)
    .where(eq(schema.loginLockouts.email, normalized));

  if (success) {
    if (existing && (existing.failedCount > 0 || existing.lockedUntil)) {
      await db
        .update(schema.loginLockouts)
        .set({ failedCount: 0, lockedUntil: null, updatedAt: new Date() })
        .where(eq(schema.loginLockouts.email, normalized));
    }
    return;
  }

  const nextCount = (existing?.failedCount ?? 0) + 1;
  const shouldLock = nextCount >= LOCKOUT_THRESHOLD;
  const lockedUntil = shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null;
  // Zera o contador junto com o lock: depois de expirar, a conta começa do
  // zero de novo (5 tentativas pra bloquear de novo), não já "quase lá".
  const failedCount = shouldLock ? 0 : nextCount;

  if (existing) {
    await db
      .update(schema.loginLockouts)
      .set({ failedCount, lockedUntil, updatedAt: new Date() })
      .where(eq(schema.loginLockouts.email, normalized));
  } else {
    await db.insert(schema.loginLockouts).values({ email: normalized, failedCount, lockedUntil });
  }
}
