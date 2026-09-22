# Dockerfile de scaffold (T03). Mesma imagem base de apps/api (seção 14.1 do
# plano); só o comando de execução muda. Ainda não otimizado para cache/tamanho.
FROM node:22.16.0-slim AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/worker... build

FROM node:22.16.0-slim AS runtime
RUN corepack enable
WORKDIR /app
COPY --from=build /repo/apps/worker/dist ./dist
COPY --from=build /repo/node_modules ./node_modules
USER node
CMD ["node", "dist/main.js"]
