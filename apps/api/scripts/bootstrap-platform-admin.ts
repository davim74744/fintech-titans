/**
 * Bootstrap do primeiro platform_admin (seção 5.3A do plano: "por comando
 * operacional autorizado/auditado, nunca por registro público ou credencial
 * padrão"). Não existe endpoint HTTP para isto de propósito — conceder o
 * primeiro papel de plataforma exige acesso direto ao banco/servidor, não
 * uma sessão já autenticada (que não existiria ainda).
 *
 * Uso: DATABASE_OWNER_URL=postgres://<role dona>@... \
 *      pnpm --filter @fintech-titans/api exec tsx scripts/bootstrap-platform-admin.ts <email>
 * O usuário precisa já existir (cadastro normal por email/senha primeiro).
 * A linha resultante tem grantedBy = o próprio userId — esse self-grant só é
 * possível por este script (o endpoint da API exige um platform_admin
 * existente para conceder), o que o torna identificável na auditoria.
 *
 * `DATABASE_OWNER_URL`, não `DATABASE_URL` (achado da revisão geral pós-T19,
 * também registrado como pendência no ADR 003 "Achado menor"): `DATABASE_URL`
 * é a role `app_runtime`, sujeita à política de RLS de
 * `platform_role_assignments` (`withCheck: isPlatformStaff`) — que é
 * impossível de satisfazer na primeira concessão (ainda não existe staff pra
 * confirmar o próprio bootstrap). Só a role dona das tabelas (que ignora RLS
 * por padrão no Postgres — o mesmo mecanismo usado por
 * `packages/db/src/bootstrap-runtime-role.ts` e por `connectionUri` nos
 * testes) consegue rodar este script de verdade.
 */
import { createDb, schema } from '@fintech-titans/db';
import { eq } from 'drizzle-orm';

async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  if (!ownerUrl) {
    console.error('DATABASE_OWNER_URL não definida — precisa da connection string da role DONA');
    console.error('das tabelas (não a app_runtime de DATABASE_URL), ver comentário deste arquivo.');
    process.exitCode = 1;
    return;
  }
  const db = createDb(ownerUrl);

  const email = process.argv[2];
  if (!email) {
    console.error('uso: bootstrap-platform-admin.ts <email>');
    process.exitCode = 1;
    return;
  }

  const [user] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  if (!user) {
    console.error(`usuário não encontrado para o e-mail: ${email}`);
    console.error('cadastre a conta pelo fluxo normal (email/senha) antes de rodar este script.');
    process.exitCode = 1;
    return;
  }

  const [existing] = await db
    .select()
    .from(schema.platformRoleAssignments)
    .where(eq(schema.platformRoleAssignments.userId, user.id));
  if (existing) {
    console.error(
      `usuário ${email} já tem uma atribuição de papel de plataforma (${existing.role}, ${existing.status}).`,
    );
    process.exitCode = 1;
    return;
  }

  const [assignment] = await db
    .insert(schema.platformRoleAssignments)
    .values({ userId: user.id, role: 'platform_admin', grantedBy: user.id, status: 'active' })
    .returning();

  console.log(
    `platform_admin concedido a ${email} (userId=${user.id}, assignmentId=${assignment?.id}).`,
  );
  console.log(
    'Habilite MFA (TOTP) imediatamente e use /platform/elevate antes de conceder outros papéis.',
  );
}

main()
  .then(() => process.exit())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
