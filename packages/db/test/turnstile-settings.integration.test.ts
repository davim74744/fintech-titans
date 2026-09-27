import { randomUUID } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/client.js';
import { withRequestContext } from '../src/context.js';
import * as schema from '../src/schema/index.js';
import { startTestDatabase } from './setup.js';

/**
 * `turnstile_settings` é a única tabela do schema com política de SELECT
 * aberta pra todo mundo (`using: true`, sem exigir sessão/contexto RLS
 * nenhum) — a tela de login precisa ler isso antes de qualquer usuário
 * existir. Este teste confirma as duas metades dessa política: leitura sem
 * contexto nenhum funciona, escrita sem `platform_staff` é bloqueada.
 */

let container: StartedPostgreSqlContainer;
let db: ReturnType<typeof createDb>;
let ownerDb: ReturnType<typeof createDb>;

const adminId = randomUUID();

beforeAll(async () => {
  const database = await startTestDatabase();
  container = database.container;
  db = createDb(database.runtimeConnectionUri);
  ownerDb = createDb(database.connectionUri);

  await ownerDb.insert(schema.user).values({
    id: adminId,
    name: 'Admin',
    email: 'admin@example.com',
    phone: '5511999999999',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

describe('turnstile_settings RLS', () => {
  it('leitura sem contexto de sessão nenhum funciona (tabela vazia = lista vazia, não erro)', async () => {
    const rows = await db.select().from(schema.turnstileSettings);
    expect(rows).toEqual([]);
  });

  it('insert sem platform_staff é bloqueado pela política de RLS', async () => {
    await expect(
      withRequestContext(db, { userId: adminId }, (tx) =>
        tx.insert(schema.turnstileSettings).values({ enabled: true, mode: 'invisible' }),
      ),
    ).rejects.toThrow();
  });

  it('insert com platform_staff funciona, e a leitura sem contexto nenhum enxerga a linha', async () => {
    await withRequestContext(db, { userId: adminId, platformStaff: true }, (tx) =>
      tx.insert(schema.turnstileSettings).values({
        enabled: true,
        mode: 'invisible',
        siteKey: '1x00000000000000000000AA',
        updatedBy: adminId,
      }),
    );

    const rows = await db.select().from(schema.turnstileSettings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'default',
      enabled: true,
      mode: 'invisible',
      siteKey: '1x00000000000000000000AA',
    });
  });

  it('update sem platform_staff não afeta nenhuma linha (USING filtra, não é erro); com platform_staff funciona', async () => {
    // RLS de UPDATE filtra a linha da visibilidade (como um WHERE implícito)
    // em vez de lançar erro — por isso o retorno é uma lista vazia, não uma
    // rejeição, mesmo a linha existindo de verdade (a leitura acima provou
    // isso).
    const blocked = await withRequestContext(db, { userId: adminId }, (tx) =>
      tx
        .update(schema.turnstileSettings)
        .set({ enabled: false })
        .where(eq(schema.turnstileSettings.id, 'default'))
        .returning(),
    );
    expect(blocked).toEqual([]);

    const stillEnabled = await db.select().from(schema.turnstileSettings);
    expect(stillEnabled[0]).toMatchObject({ enabled: true, mode: 'invisible' });

    await withRequestContext(db, { userId: adminId, platformStaff: true }, (tx) =>
      tx
        .update(schema.turnstileSettings)
        .set({ enabled: false, mode: 'managed' })
        .where(eq(schema.turnstileSettings.id, 'default')),
    );

    const rows = await db.select().from(schema.turnstileSettings);
    expect(rows[0]).toMatchObject({ enabled: false, mode: 'managed' });
  });
});
