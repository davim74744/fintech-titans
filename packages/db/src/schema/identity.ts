import { ORG_ROLES, PLATFORM_ROLES } from '@fintech-titans/domain';
import { relations, sql } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { currentTenantId, currentUserId, isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Organização, loja e memberships (seção 11 do plano, grupo "Identidade").
 * Better Auth (./auth.ts, gerado pela CLI) cuida de user/session/account/2FA/
 * passkey; estas tabelas são domínio nosso — Better Auth não sabe o que é
 * uma organização, loja ou papel de plataforma.
 *
 * RLS (T05, seção 11: "RLS como segunda barreira... papel runtime sem
 * BYPASSRLS e sem ownership das tabelas"). Três variáveis de sessão,
 * definidas via SET LOCAL dentro de transação por packages/db/src/context.ts
 * — nunca aceitas de fora (ver `roles.ts` para a role sem BYPASSRLS):
 *   - app.user_id: sempre presente numa requisição autenticada.
 *   - app.tenant_id: presente só quando a requisição está escopada a UMA
 *     organização (ex.: POST /organizations/:id/stores).
 *   - app.platform_staff: 'true' só quando o PermissionGuard já confirmou
 *     (consulta self-scope, sem RLS de tenant) que o usuário tem papel de
 *     plataforma ativo — não é bypass genérico, é setado pelo nosso próprio
 *     código depois de autorizar, nunca pelo cliente.
 */

export const orgRoleEnum = pgEnum('org_role', ORG_ROLES);
export const platformRoleEnum = pgEnum('platform_role', PLATFORM_ROLES);
export const platformRoleStatusEnum = pgEnum('platform_role_status', ['active', 'revoked']);

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('organizations_member_or_staff', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or exists (
        select 1 from memberships m
        where m.organization_id = ${t.id} and m.user_id = ${currentUserId}
      )`,
    }),
    // Autoatendimento: qualquer usuário autenticado cria sua própria organização.
    pgPolicy('organizations_insert_self_service', {
      for: 'insert',
      to: appRuntimeRole,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('stores_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/** Papel de organização. Único por (organização, usuário). */
export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    role: orgRoleEnum('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('memberships_org_user_unique').on(t.organizationId, t.userId),
    // Self-scope (para /me listar as próprias organizações, sem contexto de
    // tenant nenhum definido) OU tenant-scope (para a própria org gerenciar
    // equipe) OU staff de plataforma.
    pgPolicy('memberships_self_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * Concessão explícita de acesso a uma loja para membros não-owner (owner
 * acessa todas as lojas da própria organização sem grant — ver
 * packages/domain/src/identity/context.ts:hasStoreAccess).
 */
export const storeGrants = pgTable(
  'store_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('store_grants_store_user_unique').on(t.storeId, t.userId),
    pgPolicy('store_grants_self_tenant_or_staff', {
      for: 'all',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId} or ${t.organizationId}::text = ${currentTenantId}`,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId} or ${t.organizationId}::text = ${currentTenantId}`,
    }),
  ],
).enableRLS();

/**
 * Papel de plataforma, separado de memberships de organização (seção 5.3A).
 * Append-only por design: revogar escreve revokedAt/status, nunca apaga a
 * linha — histórico de concessão é auditoria. Não tem organization_id (não é
 * escopado por tenant): visível para o próprio usuário (self, usado por
 * /me) ou para quem já foi confirmado como staff de plataforma (usado pelo
 * admin em /platform/role-assignments).
 */
export const platformRoleAssignments = pgTable(
  'platform_role_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    role: platformRoleEnum('role').notNull(),
    status: platformRoleStatusEnum('status').notNull().default('active'),
    grantedBy: text('granted_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    pgPolicy('platform_role_assignments_self_or_staff', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
    // Grant/revoke exigem platform_admin + MFA recente — já checado no
    // PermissionGuard antes do handler rodar (authorize()); aqui é só a
    // segunda barreira, não a primeira.
    pgPolicy('platform_role_assignments_write_staff_only', {
      for: 'insert',
      to: appRuntimeRole,
      withCheck: isPlatformStaff,
    }),
    pgPolicy('platform_role_assignments_update_staff_only', {
      for: 'update',
      to: appRuntimeRole,
      using: isPlatformStaff,
      withCheck: isPlatformStaff,
    }),
  ],
).enableRLS();

/**
 * Auditoria de eventos sensíveis de sessão/autenticação (auditoria de
 * segurança do login, item 7/8; seção 12 do plano: "registrar sessão e
 * método... para mudanças de alto risco"). Escopo desta v1, deliberadamente
 * contido — não duplica `platform_role_assignments` (já é sua própria
 * auditoria append-only de grant/revoke) e não cobre 2FA/passkey
 * (`two_factor`/`passkey`, tabelas do Better Auth): aquelas mudam via
 * `ctx.context.adapter` cru dentro dos plugins, sem passar pelos
 * `databaseHooks` oficiais (que só cobrem os modelos "base" — user, account,
 * session, verification) — logar aquilo certo exigiria interceptar rota por
 * rota, com risco real de atribuir evento errado; melhor não logar do que
 * logar errado. Cobre: criação de sessão (login bem-sucedido, qualquer
 * método) e tentativas de elevação de segurança (`/api/security/elevate`,
 * `/api/platform/elevate`) — os dois pontos onde já temos o dado certo em
 * código nosso, sem adivinhar.
 */
export const securityEventTypeEnum = pgEnum('security_event_type', [
  'session_created',
  'elevation_succeeded',
  'elevation_failed',
]);

export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    type: securityEventTypeEnum('type').notNull(),
    metadata: jsonb('metadata'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy('security_events_self_or_staff', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
    pgPolicy('security_events_insert_self_or_staff', {
      for: 'insert',
      to: appRuntimeRole,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

/**
 * Dispositivos/navegadores reconhecidos por usuário (MAIL-05, docs/plan.md).
 * `deviceId` é o valor de um cookie próprio, opaco e ASSINADO (HMAC via
 * `ctx.setSignedCookie`/`AUTH_SECRET`, mesmo mecanismo do cookie de sessão do
 * Better Auth) — nunca reaproveita o cookie `trust_device` do plugin
 * `two-factor` (propósito diferente: aquele só pula o desafio TOTP, não
 * deveria também silenciar o alerta de segurança). Sem PII: não guarda IP
 * nem user-agent aqui (isso já fica em `security_events`), só o suficiente
 * pra responder "esse navegador já é conhecido?" na próxima sessão criada.
 */
export const recognizedDevices = pgTable(
  'recognized_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    deviceId: text('device_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('recognized_devices_user_device_unique').on(t.userId, t.deviceId),
    pgPolicy('recognized_devices_self_or_staff', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
    pgPolicy('recognized_devices_insert_self_or_staff', {
      for: 'insert',
      to: appRuntimeRole,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
    pgPolicy('recognized_devices_update_self_or_staff', {
      for: 'update',
      to: appRuntimeRole,
      using: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
      withCheck: sql`${isPlatformStaff} or ${t.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

/**
 * Lockout por conta no login por senha (auditoria de segurança do login,
 * item 8/8; seção 12 do plano). Achado real: o rate limit do Better Auth
 * (3 tentativas/10s, `storage: 'memory'`) é só por IP — um ataque
 * distribuído (várias origens, mesma conta) passa batido. `two_factor` já
 * tem `failedVerificationCount`/`lockedUntil` próprios, mas só cobre o
 * desafio de TOTP, não o par e-mail+senha em si.
 *
 * Chaveado por e-mail normalizado, não por `userId` — no momento da
 * tentativa de login ainda não sabemos se a conta existe (e não podemos
 * revelar isso pela resposta, sob risco de virar oráculo de enumeração).
 * Um e-mail inexistente acumula falha do mesmo jeito que um existente com
 * senha errada — o lockout em si não vaza se a conta existe. Por isso
 * também SEM RLS (diferente do resto deste arquivo): a checagem roda antes
 * de qualquer autenticação, sem `app.user_id` pra setar — mesma situação
 * das tabelas do próprio Better Auth (`user`/`session`/`account`), que
 * também não têm RLS.
 */
export const loginLockouts = pgTable('login_lockouts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  failedCount: integer('failed_count').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const organizationsRelations = relations(organizations, ({ many }) => ({
  stores: many(stores),
  memberships: many(memberships),
}));

export const storesRelations = relations(stores, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [stores.organizationId],
    references: [organizations.id],
  }),
  grants: many(storeGrants),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberships.organizationId],
    references: [organizations.id],
  }),
}));
