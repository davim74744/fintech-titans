import { randomUUID } from 'node:crypto';
import { schema, withRequestContext } from '@fintech-titans/db';
import { Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';

@Injectable()
export class OrganizationsService {
  /**
   * Cria a organização e já grava o criador como owner, na mesma transação
   * (seção 2 do plano). Sem `organizationId` no contexto — a política de
   * INSERT em organizations é aberta (self-service) e a de memberships
   * aceita `user_id = self` mesmo sem tenant ainda definido.
   *
   * O id é gerado aqui (não `defaultRandom()` do Postgres) porque `INSERT
   * ... RETURNING` também precisa passar pela política de SELECT da tabela
   * — e a de organizations só libera visibilidade via membership, que ainda
   * não existe nesse ponto (ovo-e-galinha). Sem RETURNING no insert da org,
   * esse problema some; a linha final vem de um SELECT feito DEPOIS que a
   * membership já existe, quando a política de SELECT já libera a leitura.
   */
  async createOrganization(userId: string, name: string) {
    return withRequestContext(db, { userId }, async (tx) => {
      const id = randomUUID();
      await tx.insert(schema.organizations).values({ id, name });

      await tx.insert(schema.memberships).values({
        organizationId: id,
        userId,
        role: 'owner',
      });

      const [organization] = await tx
        .select()
        .from(schema.organizations)
        .where(eq(schema.organizations.id, id));
      if (!organization) throw new Error('failed to create organization');
      return organization;
    });
  }

  async getOrganization(userId: string, organizationId: string) {
    const [organization] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)),
    );
    if (!organization) throw new NotFoundException();
    return organization;
  }

  async createStore(userId: string, organizationId: string, name: string) {
    const [store] = await withRequestContext(db, { userId, organizationId }, (tx) =>
      tx.insert(schema.stores).values({ organizationId, name }).returning(),
    );
    if (!store) throw new Error('failed to create store');
    return store;
  }

  async listStores(userId: string, organizationId: string) {
    return withRequestContext(db, { userId, organizationId }, (tx) =>
      tx.select().from(schema.stores).where(eq(schema.stores.organizationId, organizationId)),
    );
  }
}
