# Dockerfile de scaffold (T03). Adapter node do Astro, modo standalone.
FROM node:22.16.0-slim AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/checkout... build

FROM node:22.16.0-slim AS runtime
WORKDIR /app
COPY --from=build /repo/apps/checkout/dist ./dist
COPY --from=build /repo/node_modules ./node_modules
USER node
EXPOSE 4321
CMD ["node", "./dist/server/entry.mjs"]
