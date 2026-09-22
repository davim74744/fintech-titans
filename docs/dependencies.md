# Dependências — status de fechamento (T01)

Este documento rastreia o fechamento da matriz da seção 3 do plano. `V` = versão confirmada em fonte
primária na pesquisa original; `NV` = não confirmada na pesquisa original (mas já instalada e
auditada aqui). Versões abaixo são as **efetivamente resolvidas** por `pnpm install` neste scaffold
(ver `pnpm-lock.yaml`), não estimativas.

## Decisão de Node.js

O plano propõe Node 24.21.0 (LTS ativa). A máquina de desenvolvimento usada para este scaffold só
tem Node 22.16.0 instalado (LTS em manutenção nesta data). **Decisão:** manter a stack toda — dev,
CI (`.github/workflows/ci.yml`) e imagens Docker (`apps/*/Dockerfile`) — em `node:22.16.0-slim` por
enquanto, para garantir que dev/CI/produção usem exatamente a mesma versão (reprodutibilidade em
primeiro lugar, conforme a própria filosofia do plano). Isso diverge da recomendação original.
**Reavaliar** para Node 24 quando o ambiente de desenvolvimento for atualizado; até lá, não migrar
CI/produção sozinho sem re-testar toda a matriz nessa versão.

## Auditoria de segurança (`pnpm audit`)

Rodado após fechar as versões abaixo: **0 vulnerabilidades conhecidas.** Dois achados reais foram
corrigidos durante o fechamento (não hipotéticos — reproduzidos e resolvidos neste scaffold):

1. **`vitest@3.2.0` (pin inicial)** tinha duas advisories, uma crítica (GHSA-5xrq-8626-4rwp — leitura/
   execução arbitrária de arquivo quando o servidor da UI do Vitest está escutando) e uma moderada
   (GHSA-82fw-gwwq-j7x9 — path traversal via `@vitest/mocker`). Corrigido fixando `vitest@5.0.1` em
   todos os pacotes que o usam (`apps/api`, `apps/worker`, `packages/{money,contracts,domain}`).
2. **`drizzle-kit@0.31.10`** (a própria versão mais recente publicada) ainda depende da cadeia
   descontinuada `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild <=0.24.2`
   (GHSA-67mh-4wv8-2f99 — servidor de dev do esbuild aceita requisições cross-origin). Não dá para
   resolver trocando a versão do drizzle-kit (já é a mais nova). Corrigido com
   `pnpm.overrides.esbuild = "^0.25.4"` na raiz do monorepo.

## Licenças

Todas as dependências diretas usadas neste scaffold têm licença permissiva (MIT, Apache-2.0,
BlueOak-1.0.0 ou Unlicense) — nenhuma GPL/AGPL ou copyleft. Consultado via `npm view <pkg> license`
contra o registry em 2026-09-18.

| Pacote | Versão resolvida | Licença |
| --- | --- | --- |
| typescript | 5.9.3 | Apache-2.0 |
| @biomejs/biome | 2.5.14 | MIT OR Apache-2.0 |
| turbo | 2.10.13 | MIT |
| rimraf | 6.1.3 | BlueOak-1.0.0 |
| @types/node | 22.20.3 | MIT |
| astro | 7.3.3 | MIT |
| @astrojs/node | 11.1.6 | MIT |
| @astrojs/react | 6.0.6 | MIT |
| @astrojs/check | 0.9.10 | MIT |
| react / react-dom | 19.3.0 | MIT |
| vite | 7.3.6 | MIT |
| @vitejs/plugin-react | 5.2.0 | MIT |
| @refinedev/core | 5.0.12 | MIT |
| @refinedev/react-router | 2.0.4 | MIT |
| react-router | 7.18.4 | MIT |
| @tanstack/react-query | 5.103.1 | MIT |
| @tanstack/react-table | 8.21.3 | MIT |
| @base-ui/react | 1.8.0 | MIT |
| sonner | 2.0.8 | MIT |
| @nestjs/common, core, platform-fastify | 11.2.5 | MIT |
| fastify | 5.12.5 | MIT |
| @fastify/helmet | 13.1.1 | MIT |
| @fastify/cookie | 11.1.2 | MIT |
| @fastify/cors | 11.3.0 | MIT |
| nestjs-pino / pino | 4.6.1 / 9.14.0 | MIT |
| reflect-metadata | 0.2.2 | Apache-2.0 |
| rxjs | 7.8.2 | Apache-2.0 |
| zod | 4.6.5 | MIT |
| drizzle-orm | 0.45.2 | Apache-2.0 |
| drizzle-kit | 0.31.10 | MIT |
| postgres | 3.4.9 | Unlicense |
| bullmq | 5.81.5 | MIT |
| ioredis | 5.11.1 | MIT |
| tsx | 4.23.13 | MIT |
| resend | 4.8.0 | MIT |
| @react-email/components | 1.0.12 | MIT |
| @react-email/render | 2.1.0 | MIT |
| vitest | 5.0.1 | MIT |

Pacotes citados no plano como "adiar"/"não instalar" (dinero.js, socket.io, ws, zustand, MUI/Ant/Mantine,
vaul, qrcode-pix, qr-code-styling, Next.js, Alpine.js, Hono, pgmq/River/Temporal/Kafka, ClickHouse,
Workers/Pages/R2, Infisical, OpenBao) **não estão** neste scaffold, por decisão do plano (seção 3.2).

`tailwindcss`/`@tailwindcss/vite` (seção 5.2, tokens de design do `packages/ui`, T06) ainda **não
foram instalados** — entra junto da tarefa que realmente os usa, não antes. `better-auth` foi
instalado em T04 (ver seção abaixo).

Pacotes adicionados em T04, com licença: `better-auth` 1.7.5 (MIT), `@better-auth/passkey` 1.7.5
(MIT), `@simplewebauthn/server` 13.3.3 (MIT), `@node-rs/argon2` 2.2.1 (MIT),
`testcontainers`/`@testcontainers/postgresql` 12.1.0 (MIT), `concurrently` 10.0.5 (MIT), `postgres`
3.4.9 (Unlicense, devDependency de teste). `nestjs-zod` e `@nestjs/swagger` foram instalados e depois
**removidos** — ver achado abaixo.

## Achados do spike (T01)

`@nestjs/platform-fastify@11.2.5` declara `fastify@5.11.3` como dependência direta (não peer),
uma versão anterior à correção de GHSA-4mh8-r7rc-xpvc (DoS via trailers HTTP/2), corrigida em
5.12.5 — a mesma versão exigida pela seção 13 deste plano. Sem intervenção, `pnpm install` resolve
duas instâncias de `fastify` no workspace (5.11.3 via Nest, 5.12.5 via `apps/api`), o que quebra a
tipagem (`FastifyInstance` de uma versão não é atribuível à da outra) e deixaria a instância do Nest
na versão vulnerável em runtime. Resolvido com `pnpm.overrides.fastify = "5.12.5"` na raiz do
monorepo, forçando uma única instância corrigida. Reavaliar quando o Nest publicar uma versão que já
inclua fastify ≥5.12.5 como dependência própria.

Confirmado também o alerta do plano sobre `@biomejs/biome` 2.5.14: o suporte a `.astro` ainda é
experimental e gerou um falso positivo de `noUnusedImports` em `apps/checkout/src/pages/index.astro`
(import usado no corpo do template, não no frontmatter). `biome.json` exclui `**/*.astro` do linter
até isso amadurecer — não usar `--unsafe` para aceitar fixes de arquivos `.astro` sem revisar.

`pnpm build` compilava `packages/money/src/index.test.ts` para `dist/`, fazendo o Vitest rodar os
testes em duplicidade (fonte + compilado). Corrigido com `tsconfig.build.json` (exclui `*.test.ts`)
usado só pelo script `build`; `tsconfig.json` continua cobrindo os testes no typecheck normal.

## Achados do T04 (auth/organizações/lojas)

**`tsx` (esbuild) não emite `emitDecoratorMetadata` — quebra a injeção de dependência do Nest.**
Reproduzido de verdade, não é suposição: com `apps/api` rodando via `tsx watch src/main.ts`, todo
guard/controller com injeção por construtor (`SessionGuard`, `PermissionGuard`,
`OrganizationsController` etc.) recebia `undefined` no lugar da dependência injetada
(`this.reflector` era `undefined`, gerando `TypeError` e 500 em toda rota). O Nest depende de
`design:paramtypes`, emitido só por um compilador TypeScript de verdade — esbuild explicitamente não
suporta isso. Não dava pra perceber em T01/T02 porque nenhuma classe daquela fase usava injeção por
construtor. **Corrigido:** `apps/api`'s `dev` agora é `tsc -p tsconfig.json && concurrently "tsc
--watch" "node --watch dist/main.js"` — compila de verdade, sem esbuild no caminho de tipos. `tsx`
continua servindo só para scripts avulsos sem decorators (`scripts/print-auth-schema.ts`).
Confirmado corrigido testando `/live` (200) e `/me` (401 sem sessão, não 500) contra o novo fluxo.

**Biome `style/useImportType` também quebra a mesma coisa, por outro caminho.** `pnpm lint:fix`
converteu imports de classes usadas só em posição de parâmetro decorado (`@Body() dto:
CreateOrganizationDto`, `constructor(private reflector: Reflector)`) para `import type`, apagando a
metadata de tipo que o Nest precisa em runtime — mesmo sintoma (DI quebrada), causa diferente.
Biome não tem como saber que aquele "uso apenas de tipo" na verdade precisa existir em runtime.
**Corrigido:** `linter.rules.style.useImportType: "off"` no `biome.json` (workspace inteiro — o
risco de regressão silenciosa em qualquer arquivo Nest futuro não compensa o ganho estético). Todas
as classes/DTOs afetadas foram revertidas para import normal.

**`nestjs-zod` foi removido do projeto inteiro — sua dependência `@nest-zod/z@2.0.0` quebra o Zod
globalmente no processo.** Achado mais sério de T04, reproduzido contra Postgres real. `@nest-zod/z`
chama `zod.setErrorMap(...)` no top-level do módulo — só de `nestjs-zod` ser importado (mesmo que só
`createZodDto`, via `nestjs-zod/dto`), já sobrescreve o error map global do pacote `zod` inteiro para
o processo, e essa função customizada chama `zod.defaultErrorMap`, que **não existe** no Zod v4 (API
removida/renomeada). Resultado: toda validação Zod do processo passava a lançar `TypeError:
zod.defaultErrorMap is not a function` — incluindo a validação **interna do Better Auth**, que nada
tem a ver com nossos DTOs (mesma instância do pacote `zod`, `pnpm` não duplica). Sintoma: `/api/auth/
sign-in/email` (e qualquer outra rota do Better Auth) retornava 500 sempre que qualquer parte do app
importava `nestjs-zod`. **Decisão: remover `nestjs-zod` e `@nestjs/swagger`** (que só entrou como
dependência forçada do `nestjs-zod`) e escrever `apps/api/src/common/zod-pipe.ts` — um
`PipeTransform` de ~15 linhas que chama `schema.safeParse()` direto. DTOs viraram schemas Zod +
`z.infer` (sem classe, sem `createZodDto`); controllers usam `@Body(new ZodPipe(schema)) body:
Input` em vez de `@Body() dto: MinhaDto`. `@nestjs/swagger` volta a ser avaliado organicamente em T12
(docs da API), não como consequência forçada de outra biblioteca.

**O parser de JSON padrão do Fastify consome o corpo antes de um handler cru poder lê-lo.**
`apps/api/src/auth/register-auth-routes.ts` usa `toNodeHandler` do Better Auth, que constrói um
`Request` Fetch a partir de `request.raw` (o `IncomingMessage` puro). Mas o Fastify já parseia
`application/json` e consome o stream antes do handler rodar — então `getRequest()` do `better-call`
via o stream vazio (`readableEnded === true`) e cai num fallback que procura `request.raw.body`, que
nunca existe (Fastify guarda o corpo parseado em `request.body`, no wrapper, não no `IncomingMessage`
cru). Sintoma: todo `POST /api/auth/*` com corpo (sign-up, sign-in, etc.) retornava 400 "expected
object, received undefined", mesmo com payload válido. **Corrigido** registrando as rotas do Better
Auth num escopo Fastify isolado (`fastify.register(async (instance) => {...})`) com
`removeContentTypeParser` + `addContentTypeParser('application/json', {parseAs: 'string'}, ...)`
devolvendo o texto bruto (sem `JSON.parse`), e reanexando esse texto em `request.raw.body` antes de
chamar o handler — só afeta essas rotas, o resto do app continua com o parser padrão do Fastify.

**Chamar `auth.api.xxx()` direto no servidor descarta qualquer `Set-Cookie` que o endpoint gere
internamente, a menos que se passe `returnHeaders: true`.** Achado mais sutil de T04 — levou uma
sessão inteira de debug com logs dentro do `node_modules` (revertidos depois) pra confirmar.
`POST /platform/elevate` chama `auth.api.verifyTOTP(...)` para validar o código TOTP; essa chamada
**rotaciona a sessão** internamente (apaga o token antigo do banco, emite um novo). Sem
`returnHeaders: true`, o retorno de `auth.api.verifyTOTP()` é só o corpo — o `Set-Cookie` da sessão
nova é descartado silenciosamente. O cliente continuava mandando o token antigo (já apagado), cuja
assinatura HMAC ainda validava (`verifySignature` só confere a assinatura, não consulta o banco), mas
`internalAdapter.findSession(token)` não encontrava mais o registro — daí `/me` e qualquer rota
seguinte voltavam 401 mesmo com um cookie "corretamente assinado". **Corrigido:** `PlatformController
.elevate` chama `verifyTOTP({..., returnHeaders: true})`, obtém `{ headers, response }`, e repassa
`headers.getSetCookie()` para o `reply` do Fastify antes de setar o próprio cookie de elevação MFA.
Regra geral daqui pra frente: qualquer chamada a `auth.api.*` feita fora do handler HTTP nativo do
Better Auth (ou seja, por código nosso) deve usar `returnHeaders: true` e repassar os headers,
mesmo quando parece que só se quer o corpo da resposta.

**`@better-auth/cli` (a versão estável mais recente, `1.4.21`) embute um `better-auth@1.4.21`
interno**, desalinhado do core `1.7.5` que este app usa — rodar `npx auth generate` geraria um schema
a partir de uma versão diferente da que roda em produção. **Decisão: não usar a CLI.** Em vez disso,
`apps/api/scripts/print-auth-schema.ts` chama `getSchema()` de `better-auth/db` — API pública do
MESMO pacote instalado — para extrair os campos exigidos pelos plugins habilitados
(`emailAndPassword`, `twoFactor`, `passkey`), e `packages/db/src/schema/auth.ts` foi escrito à mão a
partir dessa saída (validado depois: o próprio Better Auth reclama em runtime — "Drizzle schema
mismatch" — se o schema não bater, e parou de reclamar depois do schema escrito).

**`authOptions: BetterAuthOptions` explícito causava erro TS2742** ("inferred type... cannot be
named without a reference to .pnpm/@simplewebauthn+server...") — mas resolver anotando o tipo
explicitamente também apagava a inferência específica dos plugins (`auth.api.verifyTOTP` e
`user.twoFactorEnabled` desapareciam do tipo). Causa real: `@simplewebauthn/server` só existia
aninhado dentro do `node_modules` do plugin `@better-auth/passkey`, sem caminho direto para o
TypeScript "nomear" o tipo. **Corrigido instalando `@simplewebauthn/server@13.3.3`** (exata,
igual à que o plugin já resolvia — confirmado uma única instância no lockfile) como dependência
direta de `apps/api`, e voltando `authOptions` para `satisfies BetterAuthOptions` (preserva inferência
completa). Lição: o erro TS2742 pede um tipo nomeável, não necessariamente um tipo mais genérico.

## SBOM

Ainda não gerado — pendente de escolher/validar uma ferramenta compatível com lockfile do pnpm em
monorepo (candidatos: `cdxgen`, que declara suporte a pnpm workspaces; `@cyclonedx/cyclonedx-npm` não
lê `pnpm-lock.yaml` diretamente). Deixado para quando T25 (gate de release) precisar do artefato, para
não fixar uma ferramenta sem testá-la contra um build real.

## Spike Refine + Base UI (concluído)

`apps/panel/src/_spike/RefineBaseUiSpike.tsx` compõe `<Refine>` (com um `dataProvider` stub que só
satisfaz o contrato de tipos — nenhuma chamada real), `routerProvider` de `@refinedev/react-router`,
`QueryClientProvider` de `@tanstack/react-query` e um `Dialog` (`packages/ui/src/dialog.tsx`)
construído sobre `@base-ui/react` (namespace `Dialog.Root/Trigger/Portal/Backdrop/Popup/Title/Close`
— API diferente de Radix, confirmando o alerta da seção 5.1). Rota temporária isolada
(`/__spike/refine-base-ui`, fora do shell real) validada com `pnpm typecheck`/`pnpm build` e também
em runtime: subiu com `pnpm --filter @fintech-titans/panel dev`, o diálogo abriu no clique, sem erro
no console. Este spike **não é** o shell/dataProvider reais — isso é T06, com auth de T04 já pronto.
Remover ou substituir o arquivo `_spike/` quando T06 começar.

## Pendências restantes

- [ ] Gerar SBOM (CycloneDX) quando uma ferramenta compatível com pnpm workspaces for validada.
- [ ] Instalar e auditar `tailwindcss`/`@tailwindcss/vite` quando T06 começar.
- [ ] Reavaliar Node 22 → 24 quando o ambiente de dev for atualizado.
- [x] `pnpm audit` com os pacotes novos de T04 (better-auth, passkey, argon2, testcontainers): 0
      vulnerabilidades em 2026-09-18. Repetir antes do gate de release (seção 13).
- [x] Validar T04 com Postgres real (Testcontainers): `apps/api/test/auth-and-organizations.
      integration.test.ts`, 6/6 testes passando contra Postgres 18 real (login/logout, isolamento
      entre organizações, MFA/TOTP, concessão de papel de plataforma).
