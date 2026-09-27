# Dockerfile de scaffold (T03). Adapter node do Astro, modo standalone.
FROM node:22.16.0-slim AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/checkout... build

# Achado real (sandbox EC2, mesmo bug do apps/api/Dockerfile): copiar só
# `/repo/node_modules` quebra — o pnpm guarda a dependência direta de cada
# pacote do workspace no node_modules DELE, não hoisted pra raiz. Preservar
# a estrutura inteira do monorepo no runtime garante que a resolução de
# módulo do Node funcione igual ao build.
FROM node:22.16.0-slim AS runtime
WORKDIR /repo
COPY --from=build /repo .
USER node
EXPOSE 4321
CMD ["node", "apps/checkout/dist/server/entry.mjs"]
