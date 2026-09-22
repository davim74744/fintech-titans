# ADR 002 — Identidade, organizações e papel de plataforma (T04)

Status: implementado e validado contra Postgres real (Docker/WSL2 instalados a meio da tarefa — ver
`docs/dependencies.md`). 6/6 testes de integração passando.

## Decisão

- **Better Auth cuida só de identidade**: usuário, sessão, cookie, senha (argon2id via
  `@node-rs/argon2`, não o scrypt default), 2FA (TOTP, plugin `two-factor`) e passkeys (plugin
  `@better-auth/passkey`). Schema em `packages/db/src/schema/auth.ts`.
- **Organização/loja/membership são domínio nosso**, não o plugin `organization` do Better Auth —
  ele existe (`better-auth/plugins/organization`) mas o modelo de papéis dele não cobre o desenho de
  dois escopos (organização vs. plataforma) exigido pela seção 5.3A/12 do plano, nem o requisito de
  auditoria (`granted_by`, `revoked_at`) em `platform_role_assignments`. Schema em
  `packages/db/src/schema/identity.ts`; lógica de autorização pura (sem I/O) em
  `packages/domain/src/identity/`.
- **Autorização é negar-por-padrão**: `SessionGuard` (popula `request.authContext` do banco a cada
  requisição) e `PermissionGuard` (chama `authorize()` do domínio) são guards globais em
  `apps/api/src/auth/auth.module.ts`. Uma rota só fica pública com `@Public()` explícito.
- **Elevação de MFA para ações de plataforma sensíveis** (`platform:grant_role`,
  `platform:revoke_role`) é reautenticação por TOTP via `POST /platform/elevate`, que marca um
  cookie assinado (`@fastify/cookie`, sem cripto própria) por 5 minutos — não um segundo painel, não
  uma tabela nova. Ver `apps/api/src/auth/mfa-elevation.ts`.
- **Bootstrap do primeiro platform_admin é script de operação** (`scripts/bootstrap-platform-admin.ts`),
  nunca endpoint HTTP — não existe estado em que a API sozinha poderia conceder o primeiro papel sem
  violar "negar por padrão".

## Por que não a CLI oficial do Better Auth

`@better-auth/cli` (última estável, `1.4.21`) embute internamente `better-auth@1.4.21`, desalinhado
do core `1.7.5` que este app usa — geraria schema a partir de uma versão diferente da que roda em
produção. Em vez disso, `apps/api/scripts/print-auth-schema.ts` chama `getSchema()` de
`better-auth/db` (API pública do MESMO pacote instalado) para extrair os campos exigidos pelos
plugins habilitados, e o schema foi escrito à mão a partir dessa saída — validado pelo próprio
Better Auth em runtime (ele recusa a subir se o schema não bater).

## Achados sérios (ver `docs/dependencies.md` para o relato completo de cada um)

Quatro bugs reais, todos reproduzidos e corrigidos contra Postgres real, não hipotéticos:

1. **`tsx`/esbuild não emite `emitDecoratorMetadata`** — quebrava toda injeção por construtor do
   Nest (`this.reflector` chegava `undefined`). `apps/api`'s `dev` agora compila de verdade
   (`tsc --watch` + `node --watch dist/main.js`); `tsx` sobrou só para scripts sem decorators.
2. **Biome `style/useImportType` converte imports de classes injetáveis para `import type`**, mesmo
   sintoma por outro caminho. Regra desligada no workspace inteiro.
3. **`nestjs-zod` removido do projeto** — sua dependência `@nest-zod/z` sobrescreve o error map
   global do Zod ao ser importada e quebra a validação interna do próprio Better Auth. Substituído
   por `apps/api/src/common/zod-pipe.ts`, um `PipeTransform` de ~15 linhas.
4. **O parser de JSON padrão do Fastify consome o corpo antes do handler cru do Better Auth
   conseguir ler o stream**, e **chamar `auth.api.xxx()` direto no servidor descarta qualquer
   `Set-Cookie` interno (rotação de sessão) sem `returnHeaders: true`** — os dois juntos causavam,
   respectivamente, 400 em todo sign-up/sign-in e 401 fantasma logo após `/platform/elevate`.

Nenhum destes apareceu em T01/T02 porque nenhuma classe daquela fase usava injeção por construtor
nem chamava endpoints do Better Auth — vale lembrar disso ao integrar a próxima biblioteca externa
que faça algo "por trás" do request/response normal do Nest.

## Testes

`apps/api/test/auth-and-organizations.integration.test.ts` sobe um Postgres real via Testcontainers,
aplica as migrations e testa fim a fim: login/logout, `/me` sem sessão (401), isolamento entre
organizações (403 cruzado — BOLA), MFA (elevate exige TOTP válido, round-trip completo com um TOTP
RFC 6238 calculado no próprio teste) e concessão de papel de plataforma. **6/6 passando** contra
Postgres 18 real. `packages/domain/src/identity/permissions.test.ts` cobre a matriz de autorização
pura (sem banco), 11/11 passando.

## Limites

Sem recuperação de senha (depende de e-mail, T19). RLS no Postgres: ver `docs/adr/003-rls.md` (T05).
Matriz de permissões
cobre só identidade/organização/plataforma — recursos financeiros (saque, chave, ajuste) entram
conforme as tarefas que os implementam (T07+), seguindo o mesmo padrão de `authorize()`.
