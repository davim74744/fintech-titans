import { schema, withRequestContext } from '@fintech-titans/db';
import type { AuthContext } from '@fintech-titans/domain';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { db } from '../db.js';

@Injectable()
export class IdentityService {
  /**
   * Reconstrói o contexto de autorização do zero a cada chamada (seção 5.3A:
   * "backend obtém os papéis atuais... não confia em contexto enviado").
   * `mfaVerifiedRecently` vem de fora (cookie de elevação, ver
   * platform.controller.ts) porque não é dado de identidade — é estado da
   * requisição atual.
   *
   * Roda com `platformStaff: false` — o auto-escopo (`user_id = self`) das
   * políticas RLS já é suficiente pra ler as próprias memberships/grants/
   * platform assignments, sem precisar saber de antemão se o usuário é staff
   * (isso seria circular: é justamente o que essa consulta descobre).
   */
  async getAuthContext(userId: string, mfaVerifiedRecently: boolean): Promise<AuthContext> {
    const [orgMemberships, storeGrants, platformAssignments] = await withRequestContext(
      db,
      { userId, platformStaff: false },
      async (tx) =>
        Promise.all([
          tx
            .select({
              organizationId: schema.memberships.organizationId,
              role: schema.memberships.role,
            })
            .from(schema.memberships)
            .where(eq(schema.memberships.userId, userId)),
          tx
            .select({
              organizationId: schema.storeGrants.organizationId,
              storeId: schema.storeGrants.storeId,
            })
            .from(schema.storeGrants)
            .where(eq(schema.storeGrants.userId, userId)),
          tx
            .select({ role: schema.platformRoleAssignments.role })
            .from(schema.platformRoleAssignments)
            .where(
              and(
                eq(schema.platformRoleAssignments.userId, userId),
                eq(schema.platformRoleAssignments.status, 'active'),
              ),
            ),
        ]),
    );

    return { userId, mfaVerifiedRecently, orgMemberships, storeGrants, platformAssignments };
  }
}
