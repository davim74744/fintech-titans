import { randomUUID } from 'node:crypto';
import { createDb, schema, withRequestContext } from '@fintech-titans/db';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase } from './setup.js';

/**
 * T05 — prova a RLS como "segunda barreira" no nível bruto do banco (seção
 * 11: "tentativa com IDs cruzados"), sem passar por HTTP/guards/Nest. A
 * suíte de auth-and-organizations.integration.test.ts já cobre o BOLA na
 * camada de API (403 do PermissionGuard); aqui o alvo é provar que, mesmo
 * que o código da aplicação esqueça um WHERE ou tenha um bug de
 * autorização, o Postgres em si já filtra as linhas por tenant/usuário —
 * conectando como `app_runtime` (sem BYPASSRLS), nunca como a role dona.
 */

let container: StartedPostgreSqlContainer;
let db: ReturnType<typeof createDb>;

beforeAll(async () => {
  const database = await startTestDatabase();
  container = database.container;
  db = createDb(database.runtimeConnectionUri);
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

async function seedUser(id: string, email: string) {
  await db.insert(schema.user).values({
    id,
    name: email,
    email,
    phone: '5511999999999',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/** Mesma dança insert-then-select de organizations.service.ts (ver seu comentário: RETURNING exige política de SELECT, que só libera depois que a membership existe). */
async function seedOrganization(userId: string, name: string) {
  const id = randomUUID();
  return withRequestContext(db, { userId }, async (tx) => {
    await tx.insert(schema.organizations).values({ id, name });
    await tx.insert(schema.memberships).values({ organizationId: id, userId, role: 'owner' });
    const [organization] = await tx
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, id));
    if (!organization) throw new Error('seed failed');
    return organization;
  });
}

describe('RLS — isolamento de tenant no banco (sem HTTP)', () => {
  const userA = randomUUID();
  const userB = randomUUID();
  let orgA: { id: string };
  let orgB: { id: string };

  beforeAll(async () => {
    await seedUser(userA, 'rls-a@example.com');
    await seedUser(userB, 'rls-b@example.com');
    orgA = await seedOrganization(userA, 'Org A');
    orgB = await seedOrganization(userB, 'Org B');

    await withRequestContext(db, { userId: userA, organizationId: orgA.id }, (tx) =>
      tx.insert(schema.stores).values({ organizationId: orgA.id, name: 'Loja A' }),
    );
    await withRequestContext(db, { userId: userB, organizationId: orgB.id }, (tx) =>
      tx.insert(schema.stores).values({ organizationId: orgB.id, name: 'Loja B' }),
    );
  });

  it('SELECT sem WHERE nenhum em stores só devolve as linhas do tenant do contexto', async () => {
    const rows = await withRequestContext(db, { userId: userA, organizationId: orgA.id }, (tx) =>
      tx.select().from(schema.stores),
    );
    expect(rows.map((r) => r.organizationId)).toEqual([orgA.id]);
  });

  it('SELECT sem WHERE nenhum em memberships só devolve as linhas do próprio usuário (self-scope, sem tenant)', async () => {
    const rows = await withRequestContext(db, { userId: userA }, (tx) =>
      tx.select().from(schema.memberships),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(userA);
    expect(rows.some((r) => r.organizationId === orgB.id)).toBe(false);
  });

  it('platform_role_assignments: sem platformStaff, um usuário não enxerga a linha de outro usuário', async () => {
    await withRequestContext(db, { userId: userA, platformStaff: true }, (tx) =>
      tx.insert(schema.platformRoleAssignments).values({
        userId: userA,
        role: 'platform_admin',
        grantedBy: userA,
        status: 'active',
      }),
    );

    const asOwnUser = await withRequestContext(db, { userId: userA }, (tx) =>
      tx.select().from(schema.platformRoleAssignments),
    );
    expect(asOwnUser).toHaveLength(1);

    const asOtherUser = await withRequestContext(db, { userId: userB }, (tx) =>
      tx.select().from(schema.platformRoleAssignments),
    );
    expect(asOtherUser).toHaveLength(0);

    const asStaff = await withRequestContext(db, { userId: userB, platformStaff: true }, (tx) =>
      tx.select().from(schema.platformRoleAssignments),
    );
    expect(asStaff.length).toBeGreaterThanOrEqual(1);
  });

  it('INSERT em stores de um tenant que não é o do contexto é bloqueado pela RLS (não só pela authorize() da API)', async () => {
    let error: unknown;
    try {
      await withRequestContext(db, { userId: userA, organizationId: orgA.id }, (tx) =>
        tx.insert(schema.stores).values({ organizationId: orgB.id, name: 'loja invasora' }),
      );
    } catch (caught) {
      error = caught;
    }
    // A mensagem do Postgres vem em `.cause` (DrizzleQueryError só embrulha a query).
    expect(String((error as { cause?: unknown })?.cause)).toMatch(/row-level security/i);
  });
});
