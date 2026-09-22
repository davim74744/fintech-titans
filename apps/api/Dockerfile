# Dockerfile de scaffold (T03). Ainda não otimizado para cache de camadas ou
# tamanho mínimo de imagem — revisitar usuário non-root, base distroless e
# pinning por digest antes de T24/T25 (gates de release).
FROM node:22.16.0-slim AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/api... build

FROM node:22.16.0-slim AS runtime
RUN corepack enable
WORKDIR /app
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/node_modules ./node_modules
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
