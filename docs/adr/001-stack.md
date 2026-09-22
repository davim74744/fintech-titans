# ADR 001 — Stack inicial do monorepo

Status: aceito (ponto de partida). Origem: `plano-pesquisado-checkout-pix-codex.md`, seções 1–4.

## Decisão

- Monorepo pnpm + Turborepo, TypeScript estrito em todos os pacotes.
- `apps/checkout` e `apps/site`: Astro SSR/estático.
- `apps/panel`: React + Vite + Refine headless + Base UI/shadcn, painel único por roles.
- `apps/api` e `apps/worker`: NestJS sobre Fastify, mesma imagem/base, comandos diferentes.
- `packages/contracts`, `ui`, `domain`, `db`, `providers`, `money`, `email` conforme seção 4.
- Biome para lint/format; lefthook para hooks locais (a adicionar); Vitest/Testcontainers/Playwright para testes.

## Por que

Ver seção 1 (tabela de decisões) e seção 5.1 do plano. Resumo: painel autenticado com estado
compartilhado (filtros, cache, permissões) se beneficia de uma SPA com Refine; Astro fica restrito
a checkout/institucional, que são majoritariamente públicos e sensíveis a performance.

## Estado desta tarefa (T01)

Concluído: `pnpm install` com lockfile, matriz de versões e licenças fechada, `pnpm audit` limpo
(duas vulnerabilidades reais corrigidas — ver `docs/dependencies.md`). Decisão registrada: manter
Node 22.16.0 em dev/CI/produção (diverge do Node 24 proposto na seção 3) até o ambiente de
desenvolvimento ser atualizado — prioriza reprodutibilidade dev↔CI↔prod sobre adotar a LTS mais nova
sem poder testá-la localmente. Detalhes completos em `docs/dependencies.md`.

Spike Refine + Base UI concluído (`apps/panel/src/_spike/RefineBaseUiSpike.tsx`, rota isolada fora
do shell real) — typecheck, build e runtime (clique no diálogo, sem erro de console) confirmados.
Detalhes em `docs/dependencies.md`.

Ainda em aberto antes de qualquer integração financeira real:

1. Gerar SBOM (CycloneDX) — ferramenta compatível com pnpm workspaces ainda não validada.
2. Instalar e auditar `better-auth` (T04) e `tailwindcss` (T06) quando essas tarefas começarem —
   não fixados agora para não travar versão sem uso real.

## Limites

Nenhuma integração com parceiro PIX, nenhuma credencial e nenhum dado financeiro real existe neste
scaffold. Nada aqui constitui homologação (ver seção 9.1 / T10 do plano).
