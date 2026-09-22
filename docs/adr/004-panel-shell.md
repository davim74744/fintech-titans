# ADR 004 — Design system e shell do painel (T06)

Status: implementado e validado num navegador real, contra a API e um Postgres reais (não só
typecheck/build) — cadastro, login, onboarding de organização, criação de loja, menu por permissão,
bloqueio de `/admin` e o fluxo completo de revogação com elevação TOTP.

## Decisão

- **`packages/ui` ganhou um catálogo real** (T06, seção 5.2): `AppShell` (sidebar off-canvas no
  mobile, header fixo, skip-link), `PageHeader`, `EmptyState`/`ErrorState`/`ForbiddenState`/
  `LoadingRegion`, `StatusBadge`, `Button`. Tokens (cores, espaçamento, raio) em
  `packages/ui/src/styles.css`, mesma paleta de `apps/site` (é a mesma marca, TitansHub) — exportado
  via `"./styles.css"` em `package.json` `exports`, resolvido direto do `src/` pelo Vite do painel
  (o pacote builda com `tsc` puro, que não processa CSS).
- **`apps/panel` religado de verdade a T04/T05**, substituindo o spike de T01
  (`_spike/RefineBaseUiSpike.tsx`, removido — seu próprio comentário já dizia "remover quando T06
  entregar a integração real"): `authProvider` chama `/api/auth/*` (Better Auth) direto;
  `accessControlProvider.can()` reaproveita a MESMA `authorize()`/`hasPlatformRole()` puras de
  `packages/domain` que gateiam o backend — nunca duplicada, só reimportada; `dataProvider` só
  implementa os recursos que existem de verdade (`organizations`, `stores`), sem stub genérico
  fingindo sucesso para o que ainda não existe.
- **Menu único por permissão** (seção 5.3A): sidebar sempre mostra "Minha loja/Transações/
  Financeiro/Configurações"; "Administração" só aparece quando `hasPlatformRole()` no `/me` em cache
  é verdadeiro. Rotas `/transactions`, `/wallet`, `/settings` são `EmptyState` honestos apontando pra
  tarefa que as implementa (T11, T07/T08) — nada de dado fake pra preencher tela.
- **Onboarding embutido no dashboard**: sem organização ainda, a própria `/dashboard` mostra o
  formulário de criar organização (seção 2 do plano: "Começar com uma loja no onboarding"), sem uma
  rota `/onboarding` separada.
- **Cadastro fica na tela de login** (toggle, sem rota própria): Better Auth exige sign-in separado
  depois do sign-up pra garantir cookie de sessão válido — mesmo padrão do
  `test/client.ts`/`signUpAndSignIn` do T04.

## Achado sério: rotas da API fora de `/api/auth/*` estavam inalcançáveis pelo navegador

`apps/api/src/main.ts` nunca chamou `app.setGlobalPrefix('api')` — só a rota crua do Better Auth
(`register-auth-routes.ts`) registra `/api/auth/*` manualmente. `/me`, `/organizations`,
`/platform/*` ficavam na raiz. Isso passou despercebido em T04/T05 porque os testes de integração
sobem o Nest e batem nele diretamente (porta própria), nunca através do proxy do Caddy (produção) ou
do Vite (`vite.config.ts`, que só reencaminha `/api`) — o caminho que o navegador realmente usa.
Corrigido com `app.setGlobalPrefix('api')` em `main.ts`, espelhado no bootstrap do teste de
integração (`app.setGlobalPrefix('api')` em `auth-and-organizations.integration.test.ts`, todos os
paths do teste atualizados de `/me` para `/api/me` etc.). Só foi pego agora porque T06 foi a primeira
vez que algo bateu na API através do proxy de verdade, em vez de porta direta.

## Achado sério: `content-type: application/json` num corpo vazio quebra o parser do Fastify

`apps/panel/src/lib/api.ts`'s `apiFetch` mandava `content-type: application/json` em toda
requisição, inclusive `DELETE` sem corpo — o parser JSON padrão do Fastify rejeita isso com
`400 Bad Request: "Body cannot be empty when content-type is set to 'application/json'"`. Descoberto
testando o botão "Revogar" do `AdminPage` no navegador (não apareceria num teste que só chama a API
com `supertest`/fetch mandando corpo sempre). Corrigido: o header só é enviado quando `init.body`
existe.

## Achado de UX: corrida entre redirect client-side e cache de `/me` no login

Logo após o login, o Refine redireciona para `/dashboard` client-side (`redirectTo`). O item
"Administração" do menu depende de `/me` já resolvido — mas no momento do login não há nenhum
`useMe()` montado pra uma `invalidateQueries` disparar refetch, então o primeiro render do shell
podia usar cache desatualizado (confirmado manualmente: sem fix, só aparecia depois de F5). Corrigido
trocando o redirect do Refine por `window.location.assign('/dashboard')` (reload completo, mesmo
padrão já usado no cadastro) — busca `/me` do zero, sem essa corrida. Documentado em
`apps/panel/src/lib/auth-provider.ts`.

## Achado menor: menu off-canvas do mobile não fechava ao navegar

`AppShell` mantinha o menu aberto depois de clicar num link (só fechava via Escape/backdrop).
Corrigido com delegação de clique no `<nav>`: qualquer `<a>` clicado dentro fecha o menu, sem cada
item de navegação precisar saber do estado do shell.

## Testes

Sem suíte automatizada de UI ainda (Playwright é T-futuro, seção 3.1: `@playwright/test` P1) — a
verificação foi manual, num navegador real, contra `apps/api` + Postgres reais (container dev,
migrations aplicadas, role `app_runtime` com RLS ativa, exatamente como produção):
cadastro → login automático → onboarding (criar organização) → criar loja (dado real, via
`useList`/`useCreate` do Refine) → menu sem "Administração" pra usuário comum → `/admin` direto por
URL bloqueado com `ForbiddenState` → conceder `platform_admin` direto no banco → novo login → menu
COM "Administração" → lista de papéis carrega → clicar "Revogar" sem MFA recente abre modal de TOTP
→ cancelar fecha o modal. `pnpm turbo run typecheck build` e `apps/api`'s 10/10 testes automatizados
(T04+T05) continuam verdes.

## Limites

Sem catálogo completo da seção 5.2 (`DataTable`, `FilterBar`, `DateRange`, `Timeline`,
`ConfirmDialog`, `SecretInput`, `CopyButton`, `NotificationBell` — entram conforme a tela que
precisar deles). Sem Storybook. Sem tema claro/escuro alternável na UI (os tokens já suportam via
`data-theme="light"`, falta o toggle). Sem troca de organização (onboarding assume uma só, como o
plano permite). Concessão de novo papel de plataforma pela UI fica de fora — exigiria busca de
usuário por e-mail, endpoint que não existe ainda.
