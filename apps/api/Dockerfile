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

# Achado real (sandbox EC2, primeiro deploy de verdade): copiar só
# `/repo/node_modules` pro runtime quebra em produção — o pnpm guarda a
# dependência direta de cada pacote do workspace dentro do node_modules
# DELE (`apps/api/node_modules/reflect-metadata`, symlink pro pnpm store),
# não hoisted pra raiz do monorepo. Rodando só com o node_modules da raiz:
# "Cannot find package 'reflect-metadata'". Preservar a estrutura inteira
# do monorepo no runtime (em vez de tentar escolher só os node_modules
# certos) garante que a resolução de módulo do Node funcione igual ao
# build — não é o menor tamanho de imagem possível, mas está correto;
# revisitar junto com a otimização geral já sinalizada acima.
FROM node:22.16.0-slim AS runtime
RUN corepack enable
WORKDIR /repo
COPY --from=build /repo .
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/main.js"]
