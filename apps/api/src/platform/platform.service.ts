import { schema, withRequestContext } from '@fintech-titans/db';
import type { PlatformRole } from '@fintech-titans/domain';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';

@Injectable()
export class PlatformService {
  /**
   * Append-only por design (seção 5.3A): revogar nunca apaga a linha, só
   * marca status/revokedAt. `grantedBy` é sempre quem está autenticado —
   * nunca aceito do corpo da requisição.
   *
   * `platformStaff: true` no contexto RLS é seguro aqui porque quem chama
   * (platform.controller.ts) só chega até este método depois que o
   * PermissionGuard já confirmou platform_admin + elevação recente via uma
   * consulta auto-escopada (IdentityService.getAuthContext) — nunca a partir
   * de dado enviado pela requisição.
   */
  async grantRole(grantedBy: string, targetUserId: string, role: PlatformRole) {
    const [assignment] = await withRequestContext(
      db,
      { userId: grantedBy, platformStaff: true },
      async (tx) => {
        // Achado real (auditoria de segurança do login, item 3/8): nada
        // aqui conferia se o usuário-alvo tinha 2FA ativo antes de ganhar
        // um papel de plataforma — só quem CONCEDE precisa de elevação
        // recente (TOTP), via `@RequireAction({ requiresRecentMfa: true })`
        // em platform.controller.ts. Plano (seção 12) exige "MFA
        // obrigatório para admins", não só pra quem concede. Sem isto era
        // possível promover alguém que nunca configurou 2FA.
        const [target] = await tx
          .select({ twoFactorEnabled: schema.user.twoFactorEnabled })
          .from(schema.user)
          .where(eq(schema.user.id, targetUserId));
        if (!target) throw new NotFoundException('usuário não encontrado');
        if (!target.twoFactorEnabled) {
          throw new BadRequestException(
            'O usuário precisa ativar a verificação em duas etapas antes de receber um papel de plataforma.',
          );
        }

        return tx
          .insert(schema.platformRoleAssignments)
          .values({ userId: targetUserId, role, grantedBy, status: 'active' })
          .returning();
      },
    );
    if (!assignment) throw new Error('failed to grant platform role');
    return assignment;
  }

  async revokeRole(actingUserId: string, id: string) {
    return withRequestContext(db, { userId: actingUserId, platformStaff: true }, async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.platformRoleAssignments)
        .where(eq(schema.platformRoleAssignments.id, id));
      if (!existing) throw new NotFoundException();
      if (existing.status === 'revoked') throw new BadRequestException('already revoked');

      const [revoked] = await tx
        .update(schema.platformRoleAssignments)
        .set({ status: 'revoked', revokedAt: new Date() })
        .where(eq(schema.platformRoleAssignments.id, id))
        .returning();
      return revoked;
    });
  }

  async listAssignments(actingUserId: string) {
    return withRequestContext(db, { userId: actingUserId, platformStaff: true }, (tx) =>
      tx.select().from(schema.platformRoleAssignments),
    );
  }
}
