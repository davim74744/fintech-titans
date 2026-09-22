import { sql } from 'drizzle-orm';
import { boolean, pgEnum, pgPolicy, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { isPlatformStaff } from './rls.js';
import { appRuntimeRole } from './roles.js';

/**
 * Configuração de segurança editável pelo admin de plataforma — hoje só
 * Cloudflare Turnstile. Linha única (`id` fixo `'default'`, sempre upsert
 * nesse mesmo id, nunca mais de uma linha) — sem tabela de histórico por
 * enquanto: `updatedAt`/`updatedBy` já bastam pra saber quem mexeu por
 * último.
 *
 * A chave secreta do Turnstile NÃO mora aqui — fica em `TURNSTILE_SECRET_KEY`
 * (variável de ambiente do apps/api), nunca em banco. Só `siteKey` (chave
 * pública, segura de expor no HTML/JS do login) e os campos de liga/desliga
 * ficam aqui. Guardar segredo em texto no Postgres não é o padrão que
 * queremos estabelecer antes de existir KMS/segredos gerenciados (seção 3 do
 * plano); rotacionar o secret continua sendo tarefa de quem administra o
 * deploy, não do admin logado no painel.
 *
 * Leitura é pública de propósito (`using: true`, sem exigir
 * `app.platform_staff`): a tela de login precisa saber se o widget deve
 * aparecer ANTES de qualquer sessão existir, inclusive pra visitante nunca
 * autenticado — não dá pra exigir contexto de RLS de usuário pra isso.
 * Escrita fica restrita a staff de plataforma (checado primeiro no
 * PermissionGuard via `platform:manage_security_settings`
 * em apps/api/src/turnstile — RLS aqui é a segunda barreira, não a única).
 *
 * `mode` usa os nomes reais do Cloudflare ("Managed"/"Invisible" — a tela de
 * criação do widget no dashboard deles tem um terceiro, "Non-interactive",
 * que não oferecemos aqui por simplicidade). Isto é só um RÓTULO pra
 * lembrar qual dos dois o admin escolheu no Cloudflare ao criar o widget —
 * o modo de verdade fica preso à site key, decidido no dashboard deles, não
 * dá pra trocar via parâmetro JS depois (`appearance` só afeta QUANDO um
 * widget Managed aparece, nunca torna um widget Managed invisível nem o
 * contrário — achado real pesquisando a documentação deles).
 */
export const turnstileModeEnum = pgEnum('turnstile_mode', ['managed', 'invisible']);

export const turnstileSettings = pgTable(
  'turnstile_settings',
  {
    id: text('id').primaryKey().default('default'),
    enabled: boolean('enabled').notNull().default(false),
    mode: turnstileModeEnum('mode'),
    siteKey: text('site_key'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text('updated_by').references(() => user.id),
  },
  (_t) => [
    pgPolicy('turnstile_settings_public_read', {
      for: 'select',
      to: appRuntimeRole,
      using: sql`true`,
    }),
    pgPolicy('turnstile_settings_insert_staff_only', {
      for: 'insert',
      to: appRuntimeRole,
      withCheck: isPlatformStaff,
    }),
    pgPolicy('turnstile_settings_update_staff_only', {
      for: 'update',
      to: appRuntimeRole,
      using: isPlatformStaff,
      withCheck: isPlatformStaff,
    }),
  ],
).enableRLS();
