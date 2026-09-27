# Achado real (sandbox EC2): compose.yml declarava volumes `static-panel`/
# `static-site` pro Caddy servir, mas nenhum serviço os populava — painel e
# site ficariam vazios (404) mesmo com api/worker/checkout no ar. Job único
# (mesmo padrão do serviço `migrate`): builda os dois no estágio de build,
# copia pros volumes montados quando o container roda, sai.
FROM node:22.16.0-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @fintech-titans/panel... build
RUN pnpm --filter @fintech-titans/site... build

FROM node:22.16.0-slim
COPY --from=build /repo/apps/panel/dist /panel-dist
COPY --from=build /repo/apps/site/dist /site-dist
CMD ["sh", "-c", "cp -r /panel-dist/. /out/panel/ && cp -r /site-dist/. /out/site/ && echo static assets copied"]
