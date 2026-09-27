import type postgres from 'postgres';

/**
 * Dá LOGIN + senha à role `app_runtime` (criada pela migration 0001 via
 * `pgRole`, sem essas propriedades — drizzle-kit não modela credenciais) e
 * concede os privilégios de tabela que RLS por si só não dá (GRANT de
 * tabela e política RLS são camadas independentes; sem o GRANT, a role não
 * enxerga nem as linhas que a política deixaria passar). Cobre também as
 * tabelas do Better Auth (sem RLS própria — user/session/account/etc.), que
 * a aplicação também precisa ler/escrever.
 *
 * Idempotente: seguro rodar de novo (troca a senha, refaz os GRANTs). Não é
 * uma migration versionada porque lida com segredo (senha da role) — roda
 * uma vez por ambiente, com a senha vinda de env var, igual à própria
 * DATABASE_URL.
 *
 * Achado real (migração pro RDS): a versão anterior reafirmava
 * `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` explicitamente no ALTER
 * ROLE — redundante (a migration 0001 já cria a role "nua", esses atributos
 * já são o default do Postgres), mas o Postgres exige que quem executa o
 * ALTER ROLE tenha o próprio atributo SUPERUSER pra sequer MENCIONAR a
 * palavra-chave, mesmo sem mudar o valor. O usuário master do RDS não é
 * superuser de verdade (restrição deliberada da AWS, é `rds_superuser`, um
 * papel próprio) — "permission denied to alter role" era esse limite, não
 * um erro de permissão de tabela. Removendo as cláusulas redundantes o
 * comportamento fica idêntico (mesmos atributos, já eram false por padrão)
 * e funciona nos dois ambientes — dono local (docker-compose, superuser de
 * verdade) e RDS (rds_superuser, sem SUPERUSER literal).
 */
export async function bootstrapRuntimeRole(sql: ReturnType<typeof postgres>, password: string) {
  // Escape de aspas simples (sintaxe SQL padrão) — a senha vem de env var
  // nossa, não de entrada de usuário, mas ALTER ROLE não aceita bind param
  // para o valor de PASSWORD, então escapamos manualmente por segurança.
  const escapedPassword = password.replace(/'/g, "''");
  await sql.unsafe(`ALTER ROLE app_runtime WITH LOGIN PASSWORD '${escapedPassword}'`);
  await sql.unsafe('GRANT USAGE ON SCHEMA public TO app_runtime');
  await sql.unsafe(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime',
  );
  await sql.unsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime');
  await sql.unsafe(
    'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime',
  );
}
