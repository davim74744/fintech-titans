# Dockerfile de scaffold (T03). Mesma imagem base de apps/api (seção 14.1 do
# plano); só o comando de execução muda. Ainda não otimizado para cache/tamanho.
FROM node:22.16.0-slim AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/worker... build

# Achado real (sandbox EC2, mesmo bug do apps/api/Dockerfile): copiar só
# `/repo/node_modules` quebra — o pnpm guarda a dependência direta de cada
# pacote do workspace no node_modules DELE, não hoisted pra raiz. Preservar
# a estrutura inteira do monorepo no runtime garante que a resolução de
# módulo do Node funcione igual ao build.
FROM node:22.16.0-slim AS runtime
RUN corepack enable
WORKDIR /repo
COPY --from=build /repo .
USER node
CMD ["node", "apps/worker/dist/main.js"]
