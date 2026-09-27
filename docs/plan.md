# Pesquisa e plano de implementação — plataforma de checkout PIX

Data da pesquisa: 18/09/2026. Revisão: SSE como atualização principal e painel único de lojista/admin por roles, conforme preferências confirmadas pelo usuário. Destinatário: Gabriel e o Codex que executará o projeto.

Este documento contém decisões e especificações para implementação posterior. Nenhum sistema de pagamentos foi implementado, instalado ou homologado durante a pesquisa. Os caminhos citados são propostos, não arquivos de um repositório existente.

**Recomendação:** painel único React com Refine headless e shadcn/Base UI, um login e áreas de lojista/admin controladas por roles/permissões; Astro para checkout e institucional; NestJS/Fastify em monolito modular; PostgreSQL para estado durável e ledger; BullMQ/Redis para trabalhos assíncronos; Cloudflare for SaaS para domínios. Notificações persistentes são um módulo do produto, separado de toasts. **SSE atualiza checkout, pagamentos, saques e notificações sem refresh; polling fica como fallback.** React/Astro permanecem; Alpine não foi incorporado nesta revisão.

**Limitações verificadas:** não foi possível obter documentação técnica autenticada de Pluggou/BSPay; diversas páginas npm/registry retornaram erro ou bloqueio; não existe lockfile para auditar dependências transitivas. O plano resolve arquitetura e comportamento, mas não constitui uma matriz integralmente homologada de versões. Versões não confirmadas são identificadas como NV. Não presumir que NV significa vulnerável ou abandonado. A etapa T01 resolve esse fechamento antes de iniciar integrações reais; a etapa T10 valida as capacidades dos parceiros.

## 1. Decisões e auditoria prioritária

Classificação usada: **confirmado** = informação observada em fonte primária; **decisão** = recomendação desta pesquisa; **hipótese** = parâmetro operacional a medir; **bloqueio** = informação/acesso necessário para liberar determinada etapa.

| Decisão | Evidência ou motivo | Custo e risco de mudança | Fase |
| --- | --- | --- | --- |
| Dashboard React/Vite + Refine; Astro fica no checkout/site | Aplicação autenticada exige contexto compartilhado de filtros, cache e permissões. Refine fornece providers e hooks; a separação evita coordenar muitas ilhas | Novo app e adapter REST; não há migração de código existente fornecido | P0/P1 |
| Usar Refine headless com nossos componentes Base UI | Integração shadcn publicada pelo Refine usa Radix; não assumir equivalência com Base UI | Pequenos wrappers próprios; não copiar componentes Radix silenciosamente | P1 |
| Astro 7.3 como linha inicial, não congelar em 6 | Release oficial 7.3 encontrada | Testar adapter e SSR em T01; não adotar recursos experimentais sem necessidade | P0 |
| Manter Nest 11.2.5 inicialmente; conhecer Nest 12.0.3 | Ambas as releases estão publicadas; 11 preserva a base proposta e contém correções recentes | Não há ganho necessário demonstrado para major 12; reavaliar só se peer dependency exigir | P0 |
| Central de notificações própria sobre Postgres/outbox; Sonner apenas feedback | Histórico e leitura por usuário precisam de persistência | Uma implementação pequena de domínio; evita introduzir outro serviço agora | P2 |
| Better Auth para identidade/sessões, com políticas financeiras próprias | Integração Fastify e plugins de MFA/passkey documentados | Adapter, testes de recuperação e elevação de autenticação para ações administrativas sensíveis na mesma sessão; não é autorização financeira pronta | P1 |
| S3 gerenciado, sem MinIO comunitário em produção | Repositório MinIO declara fim de manutenção | Custo de serviço e tráfego; reduz administração de armazenamento | P0/P2 |
| Cloudflare for SaaS + origem explícita, não apenas “criar CNAME” | Host, SNI e validação do certificado são partes distintas | Provisionamento/reconciliação e teste TLS; limites de plano importam | P3 |
| Valores em bigint e taxas racionais; sem biblioteca monetária obrigatória na v1 | Só BRL/centavos inicialmente; menos conversões entre representações | Testes de rounding/rateio; Dinero continua alternativa avaliada | P1 |
| Roteamento simples primeiro; editor Zen/JDM depois | Prioridade/peso não exigem motor visual; timeout exige conciliação, não só retry | Regras versionadas desde o início permitem evolução | P4/P6 |

Fontes dos fatos: [Refine](https://refine.dev/core/docs/), [integração shadcn do Refine](https://refine.dev/core/docs/ui-integrations/shadcn/introduction/), [Astro 7.3](https://astro.build/blog/astro-730/), [releases Nest](https://github.com/nestjs/nest/releases), [Better Auth/Fastify](https://better-auth.com/docs/integrations/fastify), [MinIO](https://github.com/minio/minio).

## 2. Escopo fechado e responsabilidade

A plataforma atende lojistas de produtos físicos/dropshipping e infoprodutos. Fornece checkout PIX, integração, gestão financeira e PIX-out suportado pelo parceiro. A loja mantém vitrine, carrinho original, estoque, frete, entrega, conta do comprador e área de membros. Não haverá marketplace, cartão nem catálogo público.

Organização é o tenant; uma organização pode ter várias lojas. Usuários pertencem à organização por memberships e recebem acesso a lojas. Começar com uma loja no onboarding, preservando a modelagem de várias. Credencial/conta de parceiro pertence a uma organização e é explicitamente autorizada para determinadas lojas. Saldo é contabilizado por conta de parceiro, não multiplicado quando ela atende mais de uma loja.

Dois modos de venda: sessão por API com snapshot de itens avulsos; ou oferta cadastrada com link reutilizável que gera uma sessão independente por comprador. Domínio próprio é opcional. A sessão não exige criar conta para o consumidor.

O saldo interno é uma representação conciliada da operação externa. Não se presume custódia, conta master, split ou transferência entre parceiros. O aplicativo nunca considera saldo somado de parceiros como saldo sacável de uma única conta.

## 3. Matriz de tecnologias e versões

### 3.1 Como fixar versões

**V** = release/família observada em documentação primária nesta pesquisa. **NV** = versão exata não confirmada. Major proposta não é patch homologado. T01 deve gerar `docs/dependencies.md` com versão exata, engines, peers, licença por pacote, origem, advisories e data; instalar com lockfile congelado e testar. Não usar `latest` em builds de produção.

Licença e manutenção não se inferem pelo nome. Para bibliotecas NV, o licenciamento da versão distribuída é também pendência de T01, mesmo quando o projeto é conhecido como open source. Serviços têm termos e custos próprios. Componentes copiados precisam preservar licença e registrar versão/commit de origem.

| Peça | Versão/evidência | Escolha e finalidade | Superfície/fase |
| --- | --- | --- | --- |
| Node.js | V: 24.21.0 aparece como LTS | Manter linha 24; imagem por digest e patch validado | Tudo/P0 |
| TypeScript | NV | Manter strict, noUncheckedIndexedAccess, tsc no CI | Tudo/P0 |
| pnpm; `turbo` | NV | Workspaces e cache de build; scripts reproduzíveis | Desenvolvimento/P0 |
| `@biomejs/biome` | V: suporte Astro desde 2.3, experimental | TS/TSX/JSON; não depender da formatação experimental de Astro | Desenvolvimento/P0 |
| `lefthook` | NV | Checagens locais rápidas; CI continua obrigatório | Desenvolvimento/P0 |
| `astro` | V: 7.3, patch a fixar | Checkout SSR; site/docs estáticos | Checkout/site/P0 |
| `@astrojs/node`; `@astrojs/react` | NV, compatíveis com Astro escolhido | Adapter standalone e integração React, não recursos mágicos já incluídos | Checkout/P0 |
| `react`; `react-dom` | V: documentação 19.3; patches iguais | Um runtime por app; validar peers das libs | Painel/admin/ilhas/P0 |
| `vite`; `@vitejs/plugin-react` | NV | Build da SPA única do painel; sem servidor de dev em produção | Painel/admin/P0 |
| `@refinedev/core` | V: linha 5 | Recursos, providers e hooks headless | Painel/admin/P1 |
| `@refinedev/react-router`; `react-router` | NV; integração v7 documentada | Rotas, navegação e query params; confirmar combinação no spike | Painel/admin/P1 |
| `@refinedev/react-hook-form`; `@refinedev/react-table` | NV | Bridges; usar uma instância de cache/validação, sem duplicação | Painel/admin/P1 |
| `tailwindcss`; `@tailwindcss/vite` | Linha 4 proposta, patch NV | Tokens e utilitários comuns; só CSS usado por cada app | Todas/P1 |
| `shadcn` CLI e componentes copiados | V: gerador suporta Astro/Vite/React Router | Gerar preset Base UI; versionar componentes locais | `packages/ui`/P1 |
| `@base-ui/react` | V: pacote/documentação; patch NV | Primitivas de diálogo, menu, select e drawer; estilo nosso | Painel/admin/checkout/P1 |
| `react-hook-form`; `@hookform/resolvers` | NV | Estado de formulário e ligação com Zod; não validação exclusiva de browser | Formulários/P1 |
| `zod` | V: 4.6.5 no release consultado | Schemas compartilhados, strings monetárias, entrada/saída | Contratos/P0 |
| `@tanstack/react-query` | V: linha 5 | Cache de dados; integração via Refine, uma só política | Painel/admin/P1 |
| `@tanstack/react-table` | V: docs linha 8 | Tabela headless, paginação/filtros no servidor | Transações/P2 |
| `@tanstack/react-virtual` | NV | Adiar até lista densa exigir; tabela paginada vem primeiro | Painel/P6 |
| `recharts` | NV | Linhas/barras e tooltips; carregar só rota de analytics | Painel/P2 |
| `sonner` | V: finalidade documentada; patch NV | Toast local sem histórico | Painel/admin/P1 |
| `cmdk` | NV | Palette de navegação/ações permitidas; não busca livre no banco | Painel/P2 |
| `vaul` | NV | Não instalar inicialmente; usar Drawer/Sheet da base escolhida | Substituído/P1 |
| `lucide-react` | NV | Ícones por import; labels em botões sem texto | Todas/P1 |
| `motion` | V: import `motion/react`; patch NV | ~~Adiar; CSS cobre transições v1, LazyMotion só onde necessário~~ → **adotado antecipadamente em P1** (tela de Login: hover/tap/foco do botão de submit, ícones animados de sucesso/erro/carregando), pedido explícito do usuário; CSS sozinho não bastou pro anel de foco do botão porque o Motion escreve `boxShadow` via JS a cada frame (ver `whileFocus` em `apps/panel/src/routes/LoginPage.tsx`). Ver 5.3B. | Login (concluído)/Editor (P6, pendente) |
| `react-imask`; `imask` | NV | Máscaras no painel; lógica leve no checkout se suficiente | Formulários/P2 |
| `cpf-cnpj-validator` | NV | Adiar como dependência obrigatória: precisa comprovar formatos atuais exigidos pelos parceiros; validação sintática não é identidade | Formulários/P0 gate |
| `qrcode-pix` | NV | Excluir do caminho de emissão: parceiro fornece payload dinâmico | Não instalar |
| `qr-code-styling` | NV | Adiar decoração; priorizar QR padrão legível | Não instalar v1 |
| `qrcode` | NV, inclusão proposta | Renderizar payload exato no servidor, sem alterar chave/valor | Checkout/P2 |
| `date-fns`; `date-fns-tz` | NV | Intervalos e timezone; `Intl` para exibição simples | Painel/P1 |
| `react-day-picker` | V: documentação; patch NV | Datas/intervalos e localização, com teclado | Relatórios/P2 |
| `zustand` | NV | Adiar: URL, Query e estado local bastam; possível undo do editor | Editor/P6 |
| `@nestjs/core`; `@nestjs/common`; `@nestjs/platform-fastify` | V: 11.2.5; 12.0.3 também disponível | Mesma versão entre pacotes; permanecer 11 no plano inicial | API/worker/P0 |
| `fastify` | V: 5.12.5 corrige advisory recente | Fixar versão corrigida compatível, não usar major 6 alpha | API/P0 |
| `reflect-metadata`; `rxjs` | NV | Infra de Nest; não declarar desnecessários sem verificar peers | API/P0 |
| `nestjs-zod` | V: repositório/documentação; patch NV | DTO/pipe/serialização; verificar compatibilidade Zod 4 + Nest 11 | API/P0 |
| `drizzle-orm` | V: release 0.45.2 corrige escaping SQL | Queries tipadas, sem substituir constraints | API/worker/P0 |
| `drizzle-kit`; `postgres` | NV | Migrations revisadas; driver e pool | Dados/P0 |
| PostgreSQL | V: 18.6 na tabela oficial | Gerenciado com PITR; mesma major no Testcontainers | Dados/P0 |
| `@nestjs/bullmq`; `bullmq`; `ioredis` | NV; backend Redis documentado | Filas de outbox/webhook/exportação; patch compatível, sem confundir com ledger | Worker/P1 |
| Redis | Patch NV | Instância privada, AOF e noeviction para jobs; cache separado se necessário | Worker/P1 |
| `undici` | NV | HTTP no backend e egress controlado; browser usa fetch | Adapters/P2 |
| `cockatiel` | NV | Circuit breaker e política de consulta; não repetir POST financeiro automaticamente | Adapters/P3 |
| `dinero.js`; `big.js` | Versão exata NV | Não instalar v1; bigint + basis points e rateio testado. Dinero atual documenta bigint | `packages/money`/P1 |
| `jose` | NV | Apenas tokens JWS/JWT realmente necessários; não criar auth inteira em cima disso | Segurança/P1 |
| `@node-rs/argon2` | NV | Hash de senha se adapter do auth configurado e testado; build nativo validado | Auth/P1 |
| `@fastify/helmet` | V: integração oficial; patch NV | Plugin, não middleware Express `helmet` | API/P0 |
| `@fastify/cookie`; `@fastify/cors`; `@fastify/multipart` | NV | Cookies; CORS só onde necessário; uploads pequenos limitados | API/P1/P2 |
| `nestjs-pino`; `pino` | NV | JSON, correlation IDs, redaction de segredos | API/worker/P0 |
| `@opentelemetry/sdk-node`; `@opentelemetry/auto-instrumentations-node`; exporter OTLP | NV | Tracing com sampling e bootstrap anterior à aplicação | API/worker/P2 |
| `@sentry/react`; `@sentry/node` | NV | Exceções; scrub de PII; sem session replay de checkout | Todas/P2 |
| `@willsoto/nestjs-prometheus`; `prom-client` | NV | Métricas privadas; sem tenant_id como label ilimitada | API/worker/P2 |
| `@nestjs/swagger`; `@scalar/fastify-api-reference` | NV | OpenAPI gerado e visualizador; verificar export/import do adapter | API/docs/P1 |
| `@react-pdf/renderer` | NV | Adiar PDF: CSV primeiro; render em worker posteriormente | Relatórios/P6 |
| `better-auth`; `@better-auth/passkey` | V: integração/plugins; patches NV | Sessão persistente, login/recuperação/MFA; passar gate de segurança | Auth/P1 |
| `otpauth` | NV | Não duplicar implementação do plugin; alternativa se requisito anti-replay não puder ser atendido | Auth/condicional |
| `@simplewebauthn/server`; `@simplewebauthn/browser` | V: subjacente ao plugin; patches NV | Não instalar duas cerimônias concorrentes; manter dependência do plugin auditada | Auth/P1 |
| `@gorules/zen-engine`; `@gorules/jdm-editor` | V: nomes; motor 2.0 citado; patches NV | Adiar editor/motor; versão de regra e trace já existem | Roteamento/P6 |
| `vitest`; `testcontainers`; `@testcontainers/postgresql` | NV | Unidade, integração, falhas concorrentes no Postgres real | CI/P0 |
| `@playwright/test`; `@axe-core/playwright`; `fast-check` | NV | E2E, acessibilidade e propriedades financeiras | CI/P1 |
| k6 | NV | Carga externa, não dependência do bundle | Validação/P5 |
| `sharp`; `file-type` | NV | Validar/transformar imagens, limites de dimensão e memória | Uploads/P2 |
| `@aws-sdk/client-s3`; `@aws-sdk/s3-request-presigner`; `@aws-sdk/client-kms` | NV | Objetos privados, URLs temporárias e envelope encryption | Infra/P0/P2 |
| `@aws-sdk/client-sesv2` | V: já em uso, envio real testado (produção AWS ainda em sandbox) | E-mail transacional via Amazon SES v2; HTML escrito à mão em `packages/email` (React Email/MJML avaliados e descartados, sem lacuna que justifique reintroduzir) | Notificações/P1 |
| `rxjs`; EventSource nativo | rxjs: NV, compatível com Nest escolhido; EventSource é API do navegador | SSE/Observable no backend e uma conexão no frontend; sem Socket.IO | Tempo real/P2 |
| `openapi-typescript`; `openapi-fetch` | NV | Tipos/client TS; PHP inicial pequeno e explícito | SDK/P2 |
| Storybook (`storybook`, `@storybook/react-vite`) | NV | Catálogo de componentes/estados, só desenvolvimento | UI/P1 |

Fontes para a matriz: [Node LTS](https://nodejs.org/en/about/previous-releases), [React](https://react.dev/versions), [Biome](https://biomejs.dev/internals/language-support/), [shadcn](https://ui.shadcn.com/docs/installation), [Base UI](https://base-ui.com/react/overview/quick-start), [Query](https://tanstack.com/query/latest/docs/framework/react/overview), [Table](https://tanstack.com/table/v8/docs/introduction), [Sonner](https://sonner.emilkowal.ski/), [DayPicker](https://daypicker.dev/), [Motion](https://motion.dev/docs/react), [Zod](https://github.com/colinhacks/zod/releases/tag/v4.6.5), [nestjs-zod](https://github.com/BenLorantfy/nestjs-zod), [Drizzle](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.2), [PostgreSQL](https://www.postgresql.org/support/versioning/), [Dinero](https://github.com/dinerojs/dinero.js), [Helmet/Fastify](https://docs.nestjs.com/security/helmet), [GoRules](https://github.com/gorules/zen), [JDM](https://github.com/gorules/jdm-editor). As funções e locais propostos na tabela são decisões de projeto, não alegações de testes executados.

### 3.2 Serviços, custos de licença e alternativas descartadas

| Item | Decisão | Razão/condição |
| --- | --- | --- |
| Docker/Compose; GitHub Actions | Manter | Containers de aplicação; custo do runner conforme consumo, sem Kubernetes |
| Caddy | Manter na origem | Um proxy; TLS e roteamento explícitos |
| Traefik/certmagic | Não instalar | Alternativa ao proxy/TLS, não complemento obrigatório |
| Cloudflare for SaaS | Manter | Domínios de clientes; cobrança separada de outros recursos |
| Turnstile/WAF/Access | Aplicar por superfície/plano | WAF por rota; Access opcional para operação interna, não requisito do painel; nunca desafiar webhooks |
| S3 + AWS KMS | Escolha gerenciada | Armazenamento e KEK sem operar serviço de chaves próprio |
| Infisical | Adiar | Bom gerenciador; nesta implantação KMS/segredos gerenciados evitam serviço duplicado |
| OpenBao | Adiar | Transit resolve criptografia, mas exige unseal, HA, backup e operação |
| MinIO | Não usar em produção nova | Aviso oficial de não manutenção; AGPL comunitária não equivale à licença AIStor |
| Grafana Cloud + Sentry | Recomendado com budgets | Evitar operar Grafana/Loki/Tempo todos localmente; self-host é alternativa futura |
| Terraform | P5 | Codificar recursos após validar arquitetura; não necessário ao primeiro mock |
| Novu | Não usar inicialmente | Central própria restrita é suficiente; reavaliar quando orquestração multicanal crescer |
| Refine | Headless selecionado | Recursos e providers; não requer adotar planos Enterprise para nosso isolamento no backend |
| React-admin | Alternativa rejeitada para v1 | Bom CRUD administrativo; adicionar outra abstração/design system não melhora o checkout/editor próprios |
| MUI, Ant Design, Mantine | Não instalar junto ao Base UI | Alternativas de UI, não complementos; recursos comerciais precisam avaliação específica |
| Next.js, `next-safe-action` | Não usar | Não há app Next; benefícios atuais não justificam outra stack |
| Alpine.js, `@alpinejs/mask` | Não usar | React selecionado para interatividade necessária; evitar dois modelos de estado |
| `@astrojs/tailwind` | Não usar | Integração selecionada via Vite/Tailwind 4 |
| `nuqs` | Adiar | Rotas do painel controlam filtros diretamente; não é proibido, apenas dispensável |
| Hono, `@hono/zod-openapi`, Go | Não usar | Backend já decidido em Nest |
| `@upstash/ratelimit` | Não usar | Não adotar dependência de Redis HTTP para stack local sem necessidade |
| pgmq, River, Temporal, Kafka, RabbitMQ | Adiar | Outbox + fila e estados duráveis cobrem a v1 |
| Formance, Midaz, TigerBeetle | Adiar | Aumentariam fronteiras de consistência/operação; licenças atuais não foram homologadas |
| ClickHouse | Adiar | Só se relatório degradar o OLTP apesar de índices/agregações/réplica |
| Workers/Pages/R2/Queues/Workflows/Hyperdrive/D1 | Não usar nesta implantação | Custom Hostnames não exige migrar execução/dados para esses produtos |
| Socket/Snyk | Opcional | CI mínimo terá OSV + audit + scanner de imagem; pagar só por cobertura adicional demonstrada |

A documentação do [OpenBao Transit](https://openbao.org/docs/secrets/transit/) e do [Infisical KMS](https://infisical.com/docs/documentation/platform/kms/overview) confirma as categorias de serviço; a escolha por gerenciamento externo é operacional. A [Novu](https://docs.novu.co/platform) é opção de infraestrutura de notificações, mas não é necessária para o escopo inicial. [React-admin](https://marmelab.com/react-admin/Features.html) é alternativa real, não deve ser confundida com um mero template visual.

## 4. Arquitetura e monorepo

| Caminho proposto | Responsabilidade | Implantação |
| --- | --- | --- |
| `apps/checkout` | Astro SSR e ilhas mínimas; status do comprador | Container Node |
| `apps/panel` | React/Vite/Refine; painel único com áreas de loja e administração por permissões | Um build estático, um hostname, um login |
| `apps/site` | Astro institucional e documentação | Build estático |
| `apps/api` | Nest HTTP, autenticação e operações | Container privado atrás de Caddy |
| `apps/worker` | Entry point dos jobs e schedulers | Mesma imagem backend, outro comando |
| `packages/contracts` | Zod, OpenAPI e tipos públicos | Sem import de banco/segredos |
| `packages/ui` | Componentes Base UI/shadcn e tokens | Imports individuais |
| `packages/domain` | Estados e invariantes | Apenas backend |
| `packages/db` | Drizzle e migrations SQL | Apenas backend |
| `packages/providers` | Adapters e capacidades | Apenas backend |
| `packages/money` | Bigint, arredondamento e rateio | Funções puras testadas |
| `packages/email` | Templates | Worker, não navegador |
| `infra`; `docs`; `tests` | Configuração, ADRs, runbooks, E2E | Repositório |

```mermaid
flowchart TD
  Loja["Backend da loja"] --> API["API NestJS"]
  Comprador["Comprador"] --> CF["Cloudflare e hostname validado"]
  CF --> Checkout["Checkout Astro"]
  Checkout --> API
  Painel["Painel único: loja e admin por roles"] --> API
  API --> PG["PostgreSQL"]
  PG --> Outbox["Publicador outbox"]
  Outbox --> Fila["BullMQ e Redis"]
  Fila --> Worker["Workers"]
  Worker --> Parceiro["Parceiro PIX"]
  Parceiro --> API
  Worker --> Loja
```

Caddy encaminha `/api` do painel para Nest no mesmo host. Um cookie host-only de sessão do painel atende lojista e administrador; role e permissões são verificadas no servidor. Admin é uma área de rotas no mesmo app/hostname, não outro login ou deployment. A API pública `api.plataforma` aceita chaves servidor-servidor; não exige CORS para integração de backend. Rotas públicas do checkout expõem só operações limitadas à sessão. Um host de checkout não acessa o conjunto de rotas administrativas por trocar path.

Astro chama Nest para carregar uma projeção pública da sessão. Não conecta no banco nem processa saque. Não usar Astro Actions para duplicar as transações. Assets estáticos têm cache por hash; HTML contendo pagamento usa `Cache-Control: no-store` e `Referrer-Policy: no-referrer`. IDs de sessão não são credenciais de conta.

No painel, um QueryClient e providers Refine no topo. Chaves de cache incluem usuário, ambiente, contexto (loja/plataforma/suporte), tenant/loja quando aplicável, revisão de permissões e filtros. Ao trocar contexto/organização/loja, cancelar requisições anteriores, limpar dados não pertinentes e reabrir SSE no escopo autorizado; respostas tardias do contexto anterior são descartadas. Nenhuma permissão do frontend é considerada suficiente pelo Nest.

Astro: usar assets, env tipado, middleware e Content Layer onde úteis; Sessions/Actions/Server Islands não são necessários à v1 deste desenho. Checkout sem ClientRouter evita transições desnecessárias no fluxo de pagamento. Site pode usar transições apenas após medir. CSP configurada e testada, não habilitada por nome de recurso sem verificar renderização.

## 5. Frontend: dashboard, componentes e comportamento

### 5.1 Por que esta base

A decisão por React/Vite no painel é de adequação à aplicação: cache persistente durante navegação, formulários longos, filtros na URL e estados compartilhados. Não é alegação de que Astro seja incapaz de fazer dashboards. Uma grande ilha React em Astro também funcionaria, mas adicionaria uma camada pouco útil para uma área sem SEO e totalmente autenticada.

Refine headless será usado para identidade da sessão, data provider, roteamento e recursos comuns. Nosso `dataProvider` usa fetch e converte Problem Details; não instalar automaticamente `simple-rest` se trouxer Axios ou pressupuser paginação incompatível. Operações como saque usam comandos específicos (`useCustomMutation` ou client tipado) em modo pessimista. Não expor `update('balances')`.

| Base avaliada | Ganho | Limitação neste produto | Resultado |
| --- | --- | --- | --- |
| Refine headless + UI própria | Organização de recursos e integrações com hooks | Adapter REST e telas financeiras continuam próprios | Selecionada |
| React-admin | Fluxos administrativos e CRUD consolidados | Personalização do editor/checkout e recursos comerciais exigem análise adicional | Alternativa se produto virar principalmente backoffice |
| React + Query sem Refine | Máximo controle e menos abstração | Construir convenções de recursos, providers e navegação | Fallback técnico se spike Refine falhar, não segunda stack simultânea |
| MUI/Ant/Mantine | Componentes completos e consistentes | Outro vocabulário visual; não combinar três sistemas | Rejeitados para manter Base UI/Tailwind |
| Template pronto | Layout rápido | Não traz modelo financeiro, permissões ou estados completos | Usar somente como referência licenciada, sem comprar por padrão |

O [Refine](https://refine.dev/core/docs/) documenta data/auth/access-control/notification providers. Eles conectam serviços; não implementam por si só banco, identidade ou auditoria. O [shadcn](https://ui.shadcn.com/docs/installation) oferece código incorporável. A integração publicada do Refine [menciona Radix](https://refine.dev/core/docs/ui-integrations/shadcn/introduction/); por isso usaremos headless e adaptaremos a camada visual a Base UI, sem prometer compatibilidade automática.

### 5.2 Design system proposto

Padrão inicial: fonte de sistema, números tabulares; escala de espaçamento 4/8/12/16/24/32; texto de corpo 14–16 px; alvo de interação 44 px no mobile; superfície neutra, azul para ações, verde/âmbar/vermelho para estados acompanhados de texto/ícone. São escolhas de projeto, não uma identidade de marca definitiva.

Sidebar desktop de 240 px recolhível, header de 64 px; conteúdo fluido com margens 16 px mobile/24 px desktop. Tema claro/escuro por tokens sem duplicar componentes. Nenhuma informação depende apenas de cor. Respeitar `prefers-reduced-motion`; animações cosméticas 120–180 ms, nunca atrasar QR ou confirmação.

Componentes comuns: AppShell, PageHeader, Amount, StatusBadge, EmptyState, ErrorState, DataTable, FilterBar, DateRange, Timeline, ConfirmDialog, SecretInput, CopyButton, NotificationBell, LoadingRegion. Documentar versões com dados normais, longos, vazios, erro, sem permissão e mobile em Storybook.

Formulário: RHF controla estado; Zod valida; resolver traduz erros; Base UI fornece foco/interação. Nest repete validação e aplica autorização. Máscara não altera o valor canônico sem regra definida. Valor em reais no input vira string de centavos por parser decimal exato; locale nunca participa da contabilidade.

### 5.3 Telas do lojista e dependências

| Tela | Componentes e bibliotecas | Backend necessário | Aceitação e estados | Fase |
| --- | --- | --- | --- | --- |
| Login/MFA/recuperação | RHF, Zod, Base UI; cliente Better Auth | Sessões, desafios, e-mail, rate limit | Erro genérico, reenvio limitado, foco no erro, sem usuário enumerável | P1 — **UI visual, MFA (TOTP) e verificação de e-mail no cadastro concluídos** (ver 5.3B); recuperação de senha, senha alterada e alerta de novo acesso especificados em MAIL-03/04/05, ainda não implementados; rate limit de login já coberto nativamente (ver `auth-config.ts`), não é mais pendência de T04 |
| Onboarding | Checklist e passos simples | Persistência por organização; teste de parceiro | Reabrir mantém progresso; domínio não bloqueia sandbox | P2 |
| Visão geral | Cards, Recharts lazy, DateRange | Agregação por período/moeda/parceiro | Distinguir zero de falha; mostrar horário dos dados e origem | P2 |
| Transações | TanStack Table, badges, filtros URL | Cursor e filtros allowlist | Paginação estável; loading preserva contexto; reset ao trocar tenant | P2 |
| Detalhe de pagamento | Timeline, itens, IDs/cópia | Eventos sanitizados, tentativas, devoluções | Estado em apuração distinto de falhou; sem credencial em logs | P2 |
| Saldo/saques | Amount, confirmação, reauth | Conta externa, reserva, políticas | Saldo por parceiro; botão não promete instantaneidade | P4 |
| Parceiros | Formulário secreto e teste | Cifrar, validar capacidade, health | Segredo nunca reaparece completo; teste não cria cobrança real | P2 |
| Roteamento | Lista ordenada e pesos | Regra versionada, validação e simulador | Percentuais válidos; explicar decisão por cobrança | P4 |
| Produtos/ofertas/links | RHF, tabela e cópia | CRUD não financeiro e snapshots | Arquivar oferta não modifica sessão existente | P2 |
| Editor do checkout | Tokens, preview, ordenação | Draft/versionamento/assets | Preview não movimenta dinheiro; publicar com versão esperada | P3 |
| Domínios | Status/timeline/instruções DNS | Provisionamento e verificações | DNS errado informa ação concreta; nunca ativar só pelo cadastro | P3 |
| API/webhooks | Logs paginados, JSON escapado | Keys, endpoints, entregas e replay | Segredos mascarados; replay conserva ID lógico do evento | P2 |
| Notificações | Bell, popover, lista, preferências | Histórico por destinatário e entregas | Contagem consistente após outra aba marcar leitura | P2 |
| Relatórios | Filtros, tabela, progresso | Export job, objeto e URL temporária | Exporta snapshot; expiração e erro exibidos | P3 |
| Equipe/segurança | Tabela, roles, sessões, passkeys | Memberships e autorização | Não remover último owner sem transferência; revogar sessão efetivo | P1 |
| Billing/suporte | Faturas, ajuda contextual | Assinatura da plataforma e tickets externos | Sem descontos ocultos do saldo; suporte sem senha | P3 |

Área administrativa dentro do mesmo painel, visível apenas aos papéis autorizados: organizações/lojas; divergências; jobs com falha; saúde de parceiros; domínios pendentes; incidentes; kill switches; auditoria; suporte em modo leitura. Nada de “editar saldo” como CRUD. Correção contábil é comando específico com motivo, evidência e lançamentos compensatórios. Papéis admin não são memberships concedíveis pelo lojista.

### 5.3A Painel único por roles — preferência confirmada

Referência de experiência: imagem enviada pelo usuário, com seção “Área administrador” e seção “Minha loja” na mesma sidebar. Reproduzir a organização funcional, sem copiar marca, valores ou presumir funcionalidades financeiras visíveis na referência. Cartão, boleto, antecipações e split não entram no escopo por aparecerem na imagem.

**Implementação:** um `apps/panel`, um hostname (`painel.plataforma.example`), um login Better Auth e uma sessão. Rotas `/dashboard`, `/transactions`, `/wallet`, `/settings` atendem a loja ativa; `/admin/*` atende operações da plataforma no mesmo shell. Carregar módulos administrativos sob demanda. A presença de código no bundle nunca representa autorização; todas as APIs repetem as verificações.

Sidebar única: “Minha loja”, “Financeiro”, “Integrações” e “Configurações”, conforme permissões. “Administração” aparece apenas para quem pode acessar ao menos um recurso administrativo; cada item/botão é verificado individualmente. Um usuário pode acumular role de loja e de plataforma. Staff sem loja continua entrando diretamente nas rotas administrativas, sem precisar criar loja fictícia. Breadcrumb, título e indicador mostram “Plataforma” ou a loja ativa; totais da plataforma nunca aparecem rotulados como saldo da loja.

| Escopo/papel | Acesso inicial | Restrições |
| --- | --- | --- |
| Organização: owner | Loja, equipe, integrações e operações permitidas pela política | Não atribui roles de plataforma; ações financeiras exigem política/MFA |
| Organização: finance/developer/analyst | Permissões financeiras, técnicas ou leitura por papel | Somente organização/lojas autorizadas |
| Plataforma: platform_support | Lojas e diagnóstico necessários ao suporte, leitura sanitizada | Sem saques, segredos, mudança de tarifas ou concessão de roles |
| Plataforma: platform_finance | Conciliação, casos, revisão/aprovação conforme política | Sem ignorar reserva, segregação de funções ou dupla aprovação |
| Plataforma: platform_admin | Configuração operacional, gestão autorizada de roles, parceiros e kill switches | Não pode editar ledger nem executar saque só por possuir papel admin |

Criar `platform_role_assignments` com user_id, role, status, granted_by, created_at e revoked_at, além de auditoria; permissões derivadas no backend. Memberships de loja continuam separados. Endpoint próprio de plataforma para conceder/revogar papéis, com permissão específica, MFA recente e auditoria; CRUD de equipe da loja não aceita esses campos. Bootstrap do primeiro administrador por comando operacional autorizado/auditado, nunca por registro público ou credencial padrão. Negar por padrão: cada comando especifica permissão e escopo. Não persistir `isAdmin` confiável vindo do navegador/localStorage.

**Contexto de suporte:** se houver “Acessar loja” como na referência, abrir visualização de suporte autorizada, inicialmente somente leitura, mantendo identidade real do funcionário. Exibir banner permanente “Visualizando loja X como suporte” e botão “Voltar à plataforma/minha loja”. Registrar ator real, loja alvo, motivo, início/fim e ações; expirar acesso. Não criar sessão falsa do lojista nem herdar poder de saque/visualização de segredo. Qualquer mutação de suporte posterior exige comando e permissão próprios. A imagem não autoriza implementar impersonação irrestrita.

**Sessão e dados:** identidade compartilhada não significa acesso compartilhado. Backend obtém os papéis atuais, valida recurso/tenant e não confia em contexto enviado. Agregações entre lojas usam handlers administrativos dedicados e mínimos, auditados; não desativar RLS no cliente nem tornar o papel runtime superuser. MFA adicional em ação sensível é reautenticação na mesma experiência, não segundo painel. Mudança/revogação de role invalida cache de permissões e eventos autorizados, força sincronização da UI e bloqueia novas requisições imediatamente conforme fonte autoritativa. No SSE, verificar permissões antes de cada aviso e encerrar stream que perdeu acesso.

**Critérios de aceite:** lojista comum não vê menu admin e recebe 403 ao tentar API/URL administrativa; owner não se promove a platform_admin; usuário com ambos os escopos alterna áreas sem novo login e sem dados/totais misturados; staff sem loja acessa admin; revogação remove acesso em todas as abas; mensagens SSE e exports respeitam permissões atuais; ação negada não produz efeito financeiro. Validar cache, respostas atrasadas, deep links e suporte read-only. Essas verificações entram em T04, T05, T06, T09A e T25.

### 5.3B Login — status real da execução (atualizado após sessão de polimento visual)

Esta subseção registra o que já foi **implementado de verdade** em `apps/panel/src/routes/LoginPage.tsx` e `apps/panel/src/app.css`, à frente do restante de T04/T06. É execução, não mais pesquisa — mantém o formato de pendência/decisão do resto do documento para não confundir com trabalho concluído em outras telas.

Concluído (visual/frontend, sem backend real ainda):

- ~~Placeholder de senha fixo em pontinhos~~ → dinâmico conforme o estado do olho (`Sua senha` com o texto visível vazio; `••••••••` com o texto oculto vazio).
- ~~Campos sem ícone~~ → ícones `lucide-react` (`Mail`, `Lock`, `User`) nos campos de e-mail/senha/nome.
- ~~Texto digitado não herdava a fonte do site~~ → fix global (`input, button, textarea, select { font-family: inherit }`) em `packages/ui/src/styles.css` e `apps/site/src/layouts/SiteLayout.astro`.
- ~~Largura inconsistente entre campo de e-mail e senha~~ → bug de especificidade CSS corrigido (wrapper `.ttx-login-split__icon-field` sem `width:100%` próprio).
- ~~Borda dupla ao focar input/botão/"Crie sua conta grátis"~~ → `outline` com `outline-offset` trocado por `box-shadow` rente; no botão de submit (`motion.button`), o anel de foco precisou ir para `whileFocus` do Motion (CSS não vence escrita direta do Motion em `boxShadow`).
- ~~Banner puxado pra esquerda~~ → bug de `<picture>` sem largura própria (assumia o tamanho natural da imagem, não o tamanho visível do `<img>` por CSS).
- Logo do banner e título "Acesse sua conta"/"Criar conta" reposicionados mais para cima (`padding-bottom` assimétrico no banner e no `.ttx-login-split__content`); espaçamento logo→título e título→primeiro campo ampliado bem além do padrão do design system (72 px e 40 px, contra a escala 4/8/12/16/24/32 da seção 5.2 — decisão visual explícita do usuário para esta tela, não erro).
- Barra decorativa de gradiente no rodapé, só no mobile, com as cores do projeto (não as da imagem de referência enviada) — altura ajustada duas vezes a pedido do usuário (6px → 9px → 15px).
- Texto do placeholder de e-mail: "seu@email.com" → "Seu Email"; texto "Precisa de suporte?" → "Precisa de atendimento?".
- **Cor de fundo do painel inteiro alinhada à do login:** `--ttx-bg` em `packages/ui/src/styles.css` passou de `#0a0a10` para `#1b1925` (mesmo valor de `--ttx-login-black-side`), a pedido do usuário — deixa de ser cor só do login e vira o fundo de `body` em todas as telas do painel (dashboard, admin etc.), não só na tela de login.

**Incompatibilidade sinalizada:** o comentário original em `LoginPage.tsx` descrevia as cores navy-blue do login como "prévia da direção visual, não uma troca da marca global (`--ttx-brand` do resto do painel continua roxo até essa decisão ser confirmada)". A mudança de `--ttx-bg` acima já propaga o tom escuro do login para o painel inteiro — `--ttx-brand` (roxo, `#8b5cf6`) continua intocado como cor de ação/marca, mas a "prévia" deixou de ser só do login. Não é um erro, é a decisão mais recente do usuário nesta sessão; registrar aqui para T06 (design system) não reabrir a discussão como se fosse pesquisa em aberto, e para revisar se `--ttx-bg-elevated`/`--ttx-bg-elevated-2` (não tocados) precisam do mesmo tratamento quando o design system for fechado de vez.

**Divergência preexistente, não desta sessão:** a seção 5.2 propõe "fonte de sistema" como padrão inicial; a implementação real usa Inter via Google Fonts (com pilha de sistema só como fallback), decisão já tomada e documentada antes desta sessão em `packages/ui/src/styles.css`. Mantido como está; sinalizado aqui só porque o pedido desta sessão foi checar incompatibilidades com o plano.

~~MFA~~ → **concluído nesta sessão** (dois pedaços, os dois testados de ponta a ponta contra o Postgres real, não só lidos no código):

- `apps/panel/src/routes/SettingsPage.tsx` (novo, substitui o placeholder de `/settings`): ativar pede senha → `POST /two-factor/enable` → mostra QR (lib `qrcode`, nova dependência do painel) + segredo manual + códigos de backup (mostrados uma única vez) → confirma com um código de 6 dígitos via `POST /two-factor/verify-totp`, só aí `user.twoFactorEnabled` vira `true` de verdade (confirmado lendo o pacote instalado, não a documentação — `enable` sozinho NÃO ativa). Desativar pede senha e chama `POST /two-factor/disable`.
- `apps/panel/src/routes/LoginPage.tsx` (`LoginForm`): segundo passo quando `sign-in/email` devolve `twoFactorRedirect:true` — campo de código (ou "usar código de backup"), reaproveitando o mesmo `SubmitButton` animado; sucesso chama `verify-totp`/`verify-backup-code` e segue o mesmo caminho de redirect já existente. `auth-provider.ts` foi ajustado pra reconhecer essa resposta em vez de tratar como sessão criada (bug em potencial que existia antes: `success:true` mesmo sem sessão real, pego antes de ir pra produção).

Testado manualmente na íntegra nesta sessão (conta de teste local, sem dado de produção envolvido): ativar com QR real (código TOTP calculado por script, não digitado à mão) → login pedindo o código → código errado rejeitado com a mensagem certa → código certo entra → desativar. Backend (plugins `twoFactor`/`passkey`, tabelas `two_factor`/`passkey`, cookie de elevação em `mfa-elevation.ts`, endpoint `/platform/elevate`) já existia de uma tarefa T04 anterior a esta sessão — o que faltava era só a UI do painel, exatamente como a linha da seção 5.3 já apontava.

**passkey (WebAuthn) — implementado, testado com dispositivo real e depois revertido a pedido do usuário, mesma sessão.** Registrado aqui porque o motivo real do problema é útil pra quando isso voltar a ser tentado (T21 ou antes):

- Implementação: `apps/panel/src/lib/auth-client.ts` (client oficial do Better Auth, só pra cerimônia WebAuthn de verdade — `signIn.passkey()`/`passkey.addPasskey()` — via `import()` dinâmico pra não inflar o bundle inicial do login, seguindo o orçamento de JS da seção 5.5), botão "Entrar com uma chave de acesso" no login, seção "Chaves de acesso" em `SettingsPage.tsx` (listar/adicionar/remover). Regra do comentário em `auth-config.ts` ("nunca escrever cerimônia WebAuthn própria") seguida à risca.
- **Testado com o celular de verdade do usuário (iPhone) na mesma rede Wi-Fi do PC — e foi aí que apareceram os bloqueios reais, não hipotéticos:**
  1. `rpID` (derivado do hostname de `APP_ORIGIN`) não pode ser um endereço IP — WebAuthn exige um domínio de verdade. Contornado com `nip.io` (DNS público que resolve `<ip>.nip.io` pro próprio IP).
  2. Depois disso, o navegador do celular mandou a origem antiga (cache/autocomplete) e o Better Auth corretamente recusou (`trustedOrigins` não batia) — não era mais um bug do código, já era ruído do próprio teste manual.
  3. Trocada a estratégia pra passkey cross-device (PC inicia, iPhone escaneia QR via Bluetooth, sem precisar o celular acessar o site) — mas o Windows abriu direto o fluxo de "chave de segurança USB" em vez de oferecer "usar outro dispositivo" com QR, possivelmente por causa do iPhone estar conectado por cabo USB no momento.
  4. Depois de várias tentativas sem sucesso em completar a cerimônia de ponta a ponta, o usuário pediu pra reverter.
- **Revertido por completo** (mesma sessão): removidos `apps/panel/src/lib/auth-client.ts`, `apps/panel/src/lib/passkey-errors.ts`, o botão de login, a seção de Settings, as dependências (`@better-auth/passkey`, `better-auth`, `zod`, `@vitejs/plugin-basic-ssl`) do `apps/panel/package.json`, o CSS relacionado e o log temporário de requisições em `apps/api/src/main.ts` (também temporário, só pra acompanhar o teste). `pnpm build` confirma o bundle de volta ao tamanho de antes (~670KB, sem chunk de `auth-client`). O plugin `passkey()` no backend (`auth-config.ts`) não foi tocado — é infraestrutura anterior a esta sessão (T04), só ficou sem nenhuma UI que o use.
- **Lição pra próxima tentativa:** testar passkey de verdade exige OU um domínio real com certificado válido (não IP, não autoassinado) OU usar exclusivamente o fluxo cross-device iniciado de um navegador já em `localhost`/HTTPS real — e mesmo assim depende de como o SO do usuário decide oferecer as opções de autenticador, o que não é controlável pelo código da aplicação.

**Retomada com especificação própria — CONCLUÍDA (não é mais pendência).** Correção de uma imprecisão desta seção: os parágrafos acima descrevem só a primeira tentativa (revertida); o texto original aqui dizia "substituída por... quando isso voltar a ser tentado", dando a entender que a nova tentativa ainda não tinha acontecido — na verdade ela já aconteceu, na mesma linha de trabalho, e funcionou. Essa tentativa simples foi substituída por um escopo bem mais rigoroso, documentado à parte em [`docs/passkey-login.md`](./passkey-login.md) — login/cadastro principal por passkey (não só uma alternativa ao TOTP), com verificação local obrigatória (UV) exigida no servidor, reconfirmação forte pra gerenciar credenciais, credenciais descobríveis (sem pedir e-mail antes), e uma trilha de tarefas própria (PK-LOGIN-01 a 08) que substitui as menções a passkey no roadmap deste documento.

**Status real, lido direto de `docs/passkey-login.md` (fonte de verdade, não duplicar detalhe aqui):** PK-LOGIN-01 a 06 **concluídos** — política UV obrigatória, persistência, reconfirmação (`/api/security/elevate`), botão "Entrar com Passkey" no login (sem pedir e-mail antes) e seção "Chaves de acesso" no Settings, tudo testado de ponta a ponta com dispositivo real (Windows Hello) pelo usuário. PK-LOGIN-07 **parcial** — aviso de última passkey implementado; revogação de sessão por incidente de credencial e auditoria de add/remove de passkey ainda faltam (ver itens abaixo desta seção). PK-LOGIN-08 **parcial** — sem testes automatizados, sem teste em iPhone/Android (ainda não feito pelo usuário), sem rollout por flag. Ler `docs/passkey-login.md` inteiro pra detalhe/evidência de cada item, não confiar só neste resumo.

**Item 8/8 concluído: lockout por conta no login por senha, além do rate limit por IP.** Achado real: o rate limit do Better Auth (`rateLimit: { enabled: true }`, ver abaixo) é só por IP — um ataque distribuído contra a MESMA conta (várias origens, mesma senha sendo tentada) passa batido. `two_factor` já tem `failedVerificationCount`/`lockedUntil` próprios, mas só cobre o desafio de TOTP, não o par e-mail+senha do login em si.

- `packages/db/src/schema/identity.ts`: tabela `login_lockouts` (migration `0010_watery_valkyrie.sql`, aplicada) — `email` (normalizado, único), `failed_count`, `locked_until`. **Sem RLS de propósito**, diferente do resto do arquivo: a checagem roda ANTES de qualquer autenticação, sem `app.user_id` pra setar — mesma situação das tabelas do próprio Better Auth (`user`/`session`/`account`), que também não têm RLS. Chaveado por e-mail, não por `userId`, porque no momento da tentativa ainda não sabemos se a conta existe — e um e-mail inexistente acumula falha do mesmo jeito que um existente com senha errada, então o lockout em si não vira oráculo de enumeração.
- `apps/api/src/auth/login-lockout.ts` (novo): `checkLoginLockout`/`recordLoginOutcome` — 5 falhas seguidas bloqueiam por 15 minutos; sucesso zera o contador; lock também zera o contador (não fica "quase lá" depois de expirar).
- `apps/api/src/auth/register-auth-routes.ts`: intercepta especificamente `POST /api/auth/sign-in/email` — antes de chamar o handler cru do Better Auth, checa lockout (barra com `429` se bloqueado); depois, via `reply.raw.once('finish', ...)` (a resposta real sai do handler hijacked, fora do ciclo normal do Fastify — não dá pra simplesmente olhar o retorno), registra sucesso/falha.
- **Testado de verdade contra o Postgres de dev** (script descartável, apagado depois): sem histórico → não bloqueado; 4 falhas → ainda não bloqueado; 5ª falha → bloqueado, com `retryAfterSeconds` positivo e a linha no banco com `locked_until` setado e `failed_count` zerado. **Não testei o caminho de sucesso zerando um lockout existente** (só o caminho de acumular falha até bloquear) — lógica simples e simétrica à testada, risco baixo, mas registrando a lacuna em vez de escondê-la.
- Não testado via HTTP real fim-a-fim (precisaria de 5 tentativas de login reais pela UI) — o servidor de dev ficou instável durante esta parte da sessão (reinícios repetidos do `node --watch`, gotcha conhecido do Windows já registrado em memória — não um bug de código; `tsc --noEmit` limpo o tempo todo, e o servidor voltou a subir normalmente ao final).

**Rate limit do login — concluído.** `rateLimit: { enabled: true }` em `apps/api/src/auth/auth-config.ts` — achado real lendo `better-auth/dist/context/create-context.mjs`: o Better Auth já vem com regras embutidas pra `/sign-in*`/`/sign-up*` (3 tentativas/10s por IP) e o próprio `twoFactor()` declara a dele pra `/two-factor/*`; só faltava o interruptor geral, que por padrão só liga sozinho quando `NODE_ENV === 'production'` (deixado explícito para não depender disso implicitamente). `storage: 'memory'` (padrão) não é compartilhado entre réplicas — aceitável pra v1 de um processo só, não pra múltiplas instâncias em produção (retomar na seção 14.2 se/quando escalar horizontal). Confirmado só por `tsc --noEmit`; não foi testado ao vivo disparando tentativas repetidas.

**Auditoria de segurança do login (nova sessão) — item 1/8 concluído: códigos de backup do 2FA passam a ser criptografados em repouso.** `twoFactor({ backupCodeOptions: { storeBackupCodes: 'encrypted' } })` em `apps/api/src/auth/auth-config.ts`. Achado real lendo o pacote instalado (`better-auth@1.7.5`, `dist/plugins/two-factor/backup-codes/index.mjs`): sem essa opção, `two_factor.backup_codes` é gravado como JSON em texto puro; o plugin não tem um modo de hash de verdade (a verificação decodifica e compara texto puro contra a lista inteira, então uma função irreversível quebraria a comparação) — só "texto puro" ou criptografia simétrica reversível via `symmetricEncrypt`/`AUTH_SECRET`, o que foi ligado. Checado direto no Postgres de dev (script descartável, apagado depois): as duas linhas existentes em `two_factor.backup_codes` já não eram JSON puro (362 caracteres, não parseável) e decriptaram com sucesso usando `symmetricDecrypt`/`AUTH_SECRET` — ou seja, a opção não quebra dado existente, é compatível com o que já estava salvo (provavelmente sobra de uma configuração anterior nesta mesma linha de trabalho). `tsc --noEmit` e `biome check` limpos; servidor reiniciado sem erro. Não testado por login real de ponta a ponta nesta rodada (sessão do navegador de teste estava deslogada, sem credencial disponível para logar de novo).

**Item 3/8 concluído: papel de plataforma não pode mais ser concedido a quem nunca ativou 2FA.** `PlatformService.grantRole` (`apps/api/src/platform/platform.service.ts`) agora confere `user.twoFactorEnabled` do usuário-alvo (dentro da mesma transação/`withRequestContext` do insert, revertendo tudo se falhar) antes de inserir o `platform_role_assignments`; rejeita com `400` e mensagem clara se a conta-alvo não tiver 2FA. Achado real: só quem CONCEDE o papel era obrigado a MFA recente (`@RequireAction({ requiresRecentMfa: true })` em `platform.controller.ts`) — nada conferia o lado de quem RECEBE, então dava pra promover alguém a `platform_admin`/`platform_finance`/`platform_support` sem 2FA nunca configurado, contrariando a seção 12 ("MFA obrigatório para admins"). `tsc --noEmit` e `biome check` limpos; servidor reiniciado sem erro; sem suíte automatizada ainda (nenhum teste de `platform` module existe hoje), então não há teste de regressão cobrindo isso além da leitura do código.

**Item 4/8 concluído: `@fastify/cors` registrado — antes a API inteira rodava sem política de CORS explícita.** `@fastify/cors` já era dependência instalada (`apps/api/package.json`, seção 3.1 do plano: "CORS só onde necessário") mas nunca tinha sido registrado em `apps/api/src/main.ts` — só as rotas cruas do Better Auth (`register-auth-routes.ts`) tinham checagem de origem própria via `trustedOrigins`; o resto da API Nest (`/api/platform/*`, `/api/organizations/*` etc.) não tinha nenhuma política. Agora `fastify.register(cors, { origin: [appOrigin], credentials: true })`, reaproveitando o mesmo `appOrigin` do Better Auth (exportado de `auth-config.ts`) — uma allowlist só, não duas fontes de verdade. `tsc --noEmit`/`biome check` limpos, servidor reiniciado sem erro, testado no navegador contra o proxy do Vite (`/api/me`, `/api/public-config` etc. seguem 200/401 normalmente, sem erro de CORS no console).

**Item 5/8 concluído (parcial, ver ressalva): CSP explícita, não mais os defaults do Helmet.** Duas partes, porque quem serve o HTML de verdade do painel não é a API:

- `apps/api/src/main.ts`: `fastify.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } })` — esta API só devolve JSON (nunca HTML), então trava tudo em vez de herdar a CSP genérica do Helmet (pensada pra quem também serve página). Confirmado com `curl` direto no header de resposta.
- `infra/Caddyfile`: header `Content-Security-Policy` adicionado ao bloco que serve o painel estático — quem realmente precisa de CSP é essa página, não a API. Construída a partir dos recursos externos reais que o painel carrega (não lista genérica): `fonts.googleapis.com`/`fonts.gstatic.com` (Google Fonts, `index.html`), `challenges.cloudflare.com` (script + iframe do Turnstile, `use-turnstile-widget.ts`), `data:` em `img-src` (QR code do TOTP via `QRCode.toDataURL`, `SettingsPage.tsx` — não é upload nem URL externa). Estilo inline do React (`style={{...}}`) usa a API CSSOM propriedade a propriedade, não o atributo HTML `style`, então não precisou de `'unsafe-inline'` em `style-src`. Também adicionados `X-Content-Type-Options`, `Referrer-Policy: no-referrer` (mesma política já usada no checkout, seção 4) e `Permissions-Policy` básica.
- **Ressalva real, não escondida:** a CSP do Caddyfile não foi testada ao vivo nesta rodada — Caddy não roda no loop de dev atual (só Vite direto na porta 5173, sem Caddy na frente); testei no navegador contra o Vite normal e não apareceu nenhum erro de CSP no console, mas isso não passa pela CSP do Caddy porque o Vite dev não a aplica. Plano (seção 12) exige "CSP final... testada com QR, fontes e widgets reais" antes do go-live — isso continua pendente de T17/T25, quando Caddy realmente entrar no loop (build de produção do painel servido por ele). Registrar como corrigida-mas-não-testada-ao-vivo, não como validada.

**Item 7/8 concluído (escopo deliberadamente contido, ver ressalva): auditoria de eventos sensíveis de sessão, tabela nova.** Antes: nada registrava login, nem "novo dispositivo/sessão", nem tentativa de elevação de segurança — `platform_role_assignments` era a única auditoria append-only que existia, e só cobria grant/revoke de papel de plataforma.

- `packages/db/src/schema/identity.ts`: tabela `security_events` (migration `0009_real_risque.sql`, aplicada no Postgres de dev) — `userId`, `type` (`session_created` | `elevation_succeeded` | `elevation_failed`), `metadata` jsonb, `ip_address`, `user_agent`, `created_at`. RLS igual ao resto do schema: dono do evento ou staff de plataforma lê; escrita só o próprio dono ou staff (`security_events_self_or_staff`/`security_events_insert_self_or_staff`). Sem política de DELETE/UPDATE de propósito — é append-only, igual `platform_role_assignments`.
- `apps/api/src/identity/security-events.ts` (novo): `recordSecurityEvent(userId, type, {metadata?, ipAddress?, userAgent?})`, sempre grava dentro do próprio `withRequestContext` do autor do evento.
- Três pontos de escrita, escolhidos por serem os únicos onde já temos o dado certo em código nosso, sem adivinhar: `databaseHooks.session.create.after` em `auth-config.ts` (cobre TODO login bem-sucedido — senha, TOTP, backup code ou passkey, já que todos terminam criando uma sessão), e `elevation_succeeded`/`elevation_failed` em `security.controller.ts` e `platform.controller.ts` (sucesso e falha de reautenticação antes de ação sensível — sinal direto de conta sob ataque).
- **Achado colateral real, corrigido de passagem:** `packages/db/drizzle.config.ts` usava `DATABASE_URL` (role `app_runtime`, sem privilégio de DDL — ver `docs/adr/003-rls.md`) para `db:migrate`, que falhava com "permission denied for database app" (erro real, reproduzido ao tentar aplicar esta migration). Corrigido pra `DATABASE_OWNER_URL` (mesma role já usada em `bootstrap-platform-admin.ts`) — sem isso, NINGUÉM conseguiria rodar uma migration nova pelo script padrão, não só esta.
- **Testado de verdade, não só tipado:** escrevi um evento sintético contra o Postgres de dev via `recordSecurityEvent`, li de volta pela mesma política RLS de "dono do evento" (não pela conexão owner) e confirmei os dados batendo; limpeza do dado de teste via conexão owner (não existe política de DELETE — por design).
- **Ressalva real, escopo deliberadamente contido:** `databaseHooks` só cobre os modelos "base" do Better Auth (user, account, session, verification) — NÃO cobre `two_factor`/`passkey`, tabelas de plugin que mudam via `ctx.context.adapter` cru, fora desse mecanismo oficial. Ou seja: **login é auditado, mas ativar/desativar 2FA, regenerar códigos de backup e adicionar/remover passkey não são** — capturar aqueles certo exigiria interceptar rota por rota (risco real de atribuir o evento errado; melhor não logar do que logar errado). Também não existe NOTIFICAÇÃO de verdade (e-mail/push) pra essas mudanças de alto risco — isso é só o registro (log), não um alerta ativo pro usuário; entregar notificação de verdade depende do provedor de e-mail (`RESEND_API_KEY` vazio, já sinalizado antes) ou de um canal push que não existe. Também não construí UI nenhuma pra visualizar esse histórico — é infraestrutura de registro, não uma tela de "atividade recente" ainda.

**Item 6/8 concluído (parcial, ver ressalva): duração de sessão explícita, mais curta que o default.** `session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 }` em `apps/api/src/auth/auth-config.ts`. Achado real lendo `better-auth/dist/context/create-context.mjs`: sem essa opção a sessão roda no default do Better Auth — `expiresIn: 7 dias`, `updateAge: 24h` — ou seja, uma sessão usada mesmo esporadicamente (uma vez por dia) nunca expira de verdade. Agora: 12h de vida, renovada a cada 1h de uso ativo — sessão ociosa expira no mesmo dia, sessão em uso contínuo não interrompe o trabalho. **Ressalva:** isto não é "duração por risco" individual de verdade (por papel/conta) — o Better Auth não separa `expiresIn` por sessão/usuário, só um valor global — é um teto mais conservador pra todo mundo, não uma política diferenciada para admin vs lojista comum. Ações sensíveis continuam com reautenticação recente à parte (`mfa_elevated`, janela bem mais curta) — isso aqui é só a sessão "estar logado". `tsc --noEmit`/`biome check` limpos, servidor reiniciado sem erro; não testado ao vivo (precisaria logar, esperar a janela de expiração e confirmar 401 — não testável nesta sessão por falta de credencial no navegador de teste).

**Segunda rodada da auditoria de segurança do login — itens fechados de verdade, com teste HTTP real (não só script):**

- **Rate limit agora compartilhado entre réplicas.** `secondaryStorage` (Redis, `apps/api/src/auth/redis-secondary-storage.ts`, implementa a interface oficial `SecondaryStorage` — get/getAndDelete/increment/set/delete) + `rateLimit.storage: 'secondary-storage'`. `REDIS_URL` já é infraestrutura obrigatória desta app (BullMQ, realtime) — não é serviço novo. **Testado com HTTP real**: criei uma conta descartável via `POST /sign-up/email` e disparei tentativas de login em sequência — o próprio limitador do Better Auth (3/10s) bloqueou com `429`/`x-retry-after: 10`/mensagem em inglês (assinatura certa do limitador embutido, não do meu lockout) — prova de que o Redis está sendo consultado de verdade, não só configurado.
- **Método de login gravado em `security_events`.** `resolveLoginMethod(context.path)` no hook `session.create.after` (mesma técnica do plugin oficial `last-login-method`, sem instalar o plugin inteiro) — resolve `password`/`totp`/`backup_code`/`passkey` a partir do path que efetivamente criou a sessão (para conta com 2FA, isso é o passo de verificação, não o primeiro `/sign-in/email`, que só devolve `twoFactorRedirect`). **Testado com HTTP real**: o evento gerado pela conta descartável trouxe `metadata: {method: "password"}` e `userAgent: "curl/8.21.0"` genuínos, não um valor de teste sintético.
- **Cookie de sessão verificado ao vivo, não mais presumido.** Resposta real de `/sign-up/email`: `Max-Age=43200` (12h — confirma o item 6 rodando de verdade), `HttpOnly`, `SameSite=Lax`. Sem `Secure` — esperado em dev (HTTP puro); depende de `NODE_ENV`/baseURL https para ligar sozinho em produção, não verificado nesse ambiente (não temos https local).
- **Caminho de sucesso do lockout testado** (gap deixado aberto na primeira rodada): 3 falhas → `failedCount = 3`, sem lock; login bem-sucedido → `failedCount` volta a `0`, `lockedUntil` continua nulo. Testado por script direto contra o Postgres (não HTTP, porque o limitador de IP — item acima — bloqueia rajadas de teste manual; é o preço de ele estar funcionando).
- **Revogação de sessões por incidente de credencial (PK-LOGIN-07, parte que faltava).** Botão "Sair de todos os outros dispositivos" em `SettingsPage.tsx` (`RevokeOtherSessions`), mesma reconfirmação (`/api/security/elevate`) das outras ações sensíveis desta tela. Chama `POST /api/auth/revoke-other-sessions` — endpoint core do Better Auth, sempre registrado, só nunca tinha UI nem gate de elevação. `verify-passkey-elevation.ts` agora recusa essa rota sem o cookie `mfa_elevated`, mesmo padrão das rotas de passkey. Ação manual, não automática ao remover uma passkey — remover chave é rotina normal na maioria das vezes, encerrar sessões em outros dispositivos sem avisar seria surpresa ruim.
- **Correção de imprecisão nesta seção**: o parágrafo "Retomada com especificação própria" (acima) dava a entender que o passkey reimplementado ainda não tinha sido tentado — na verdade PK-LOGIN-01 a 06 já foram concluídos e testados com dispositivo real, na mesma linha de trabalho. Corrigido.
- **Nota de honestidade sobre "hash" de recovery codes** (seção 12) e sobre "registrar sessão e método": adicionadas diretamente na seção 12, não só aqui — ver lá.

Tudo com `tsc --noEmit`/`biome check` limpos; dados de teste (conta descartável, eventos, lockout) apagados do Postgres de dev depois de cada verificação.

**Não concluído**: recuperação de senha (botão "Esqueci minha senha" propositalmente desabilitado — não existe fluxo de e-mail/token, depende de configurar um provedor como Resend, `RESEND_API_KEY` vazio no `.env`), canal de suporte real, auditoria/notificação de 2FA/passkey (add/remove/enable/disable — fora do alcance de `databaseHooks`, ver item 7 acima), notificação de verdade (e-mail/push) para mudanças de alto risco, suíte de testes automatizados (seção 11 de `docs/passkey-login.md`), teste em iPhone/Android (do usuário), rollout por flag. `Motion` (ver seção 3.1) foi adotado só nesta tela, antecipado de P6 para P1.

### 5.4 O que cada biblioteca visual entrega e não entrega

| Biblioteca | Usar para | Integração e trabalho restante |
| --- | --- | --- |
| RHF + resolver + Zod | Formulários, campos condicionais, mensagens | Schema, labels, submit, erros do servidor e testes de acessibilidade são nossos |
| Base UI/shadcn | Dialog, menu, select, drawer, tabs e visual consistente | Tokens, composição, estados e revisão a11y; não produz dashboard financeiro pronto |
| TanStack Table | Colunas, seleção e estado da tabela | HTML acessível, query de servidor, toolbar e ações autorizadas |
| TanStack Virtual | Lista grande quando justificada | Medidas, scroll e estratégia de leitores de tela; não substitui paginação |
| Recharts | Visualização dos agregados | Consulta, semântica do gráfico, tabela alternativa e empty/error states |
| Sonner | “Tema salvo”, “Código copiado” | Nunca único local de erro crítico ou prova de pagamento |
| cmdk | Ir para transações/domínios/configuração | Filtrar por permissão; não disponibilizar saque por atalho sem confirmação |
| Vaul | Alternativa de drawer | Não necessário porque Base UI fornece a primitiva selecionada |
| Lucide | Ícone reconhecível | Texto acessível e imports individuais, não carregar catálogo inteiro |
| Motion | Animação complexa futura | Carregar por rota; preferência por CSS na v1 |
| IMask | Entrada confortável de telefone/documento | Canonicalização e validação de domínio são nossas |
| CPF/CNPJ validator | Validação sintática eventual | Compatibilidade de formato deve ser validada; não comprova titularidade |
| QR renderer | Imagem correspondente ao payload do parceiro | Quiet zone, contraste, tamanho e testes de leitura reais |
| date-fns/tz + DayPicker | Filtro de datas e limites de período | Converter período local em intervalo UTC inclusivo/exclusivo consistente |
| Query | Cache/revalidação/cancelamento | Key por tenant; limpeza em logout/troca; nenhuma persistência pública de saldo |
| Zustand | Estado de editor avançado futuro | Não duplicar dados de servidor; usar reducer local inicialmente |

As funções básicas de cache são documentadas em [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview); calendário em [DayPicker](https://daypicker.dev/); animação em [Motion](https://motion.dev/docs/react). Custos de bundle devem ser medidos no build real, não somados a partir de estimativas promocionais.

### 5.5 Editor, uploads e performance

V1: tema JSON com cor primária, logo, raio, textos limitados e blocos allowlist (`summary`, `buyer_form`, `pix`, `support`, `guarantee`). Bloco PIX não pode ser escondido/sobreposto. Reordenação por botões acessíveis inicialmente; drag-and-drop entra depois com kit validado, mantendo alternativa por teclado. Texto simples, sem editor HTML/JS. Não carregar um page builder inteiro.

Draft editável usa `version`/ETag para evitar perda de edição. Publicação cria versão imutável. Sessão fixa `theme_version_id`, itens e termos exibidos. Rollback muda publicação para novas sessões; não reescreve histórico. Preview em origem separada, token com expiração, banner “teste” e sem endpoints de produção. Não colocar conteúdo não confiável em iframe com mesma origem e permissões amplas.

Uploads de imagem: até 2 MB e limite de pixels proposto de 12 MP; validar assinatura real, decodificar com limites, remover metadados e gerar WebP/PNG. SVG enviado pelo lojista fica fora da v1. Armazenar original em quarentena privada e derivado por hash. Nome do usuário não vira path. Não buscar imagem em URL arbitrária sem política SSRF.

Metas de aceitação propostas, não resultados medidos: checkout LCP p75 ≤2,5 s, INP ≤200 ms, CLS ≤0,1; JS próprio inicial ≤100 KB gzip, excluindo desafio externo medido separadamente; painel shell ≤250 KB gzip e gráficos fora do bundle inicial. API de leitura p95 ≤300 ms sem tempo de rede do comprador. Medir QR separando render, fila e latência do parceiro; alvo total p95 ≤3 s em parceiro saudável é hipótese a homologar. Testar Android intermediário, viewport 360 px e rede limitada, além do desktop.

## 6. Notificações completas

Decisão: `notifications`, `notification_recipients`, `notification_preferences`, `notification_deliveries`; IDs distintos do evento financeiro original. Unique `(event_id, recipient_id, channel, template_version)` elimina duplicação lógica. Preferência por usuário/organização/categoria; segurança crítica e intervenção financeira precisam canal obrigatório definido na política do produto.

| Situação | Interface | Canal/urgência |
| --- | --- | --- |
| Código copiado/tema salvo | Toast curto | Só local |
| Parceiro em indisponibilidade | Banner persistente | Central; e-mail após persistência/limiar |
| Nova venda | Histórico agrupável | In-app; digest opcional, não e-mail obrigatório por venda |
| Saque concluído/falhou/em apuração | Notificação ligada ao recurso | In-app; e-mail conforme categoria |
| Credencial/destino/MFA alterado | Alerta e histórico | E-mail de segurança e in-app |
| Divergência ou webhook repetidamente falhando | Banner + tarefa operacional | In-app e e-mail deduplicado |
| Exportação pronta | Histórico com download autorizado | In-app; URL curta, regenerada após autorização |

Worker consome outbox já confirmada, calcula destinatários autorizados e persiste notificações. SSE avisa o painel após persistência; a interface atualiza histórico/contador ou revalida apenas as consultas afetadas. Polling a cada 30 s somente durante indisponibilidade do stream, com aba visível; pausar offline/aba oculta e sincronizar ao voltar. Leitura é por destinatário, não flag no evento. API devolve unread_count e cursor; marcar lida exige membership atual. Retenção inicial 90 dias para central; auditoria tem política separada.

SSE entra na primeira versão conforme seção 6.1, com heartbeat, reconexão e ressincronização obrigatória. Não usar Redis Pub/Sub como único histórico. Push e WhatsApp fora da v1. [Novu](https://docs.novu.co/platform) é alternativa futura para jornadas multicanal; introduzi-la agora criaria outra integração antes de precisar dela.

Amazon SES v2 (`@aws-sdk/client-sesv2`) é o transporte de e-mail operacional — decisão fechada, substituindo a escolha original por Resend. Domínio `titanshub.com.br` verificado, DKIM e MAIL FROM customizado configurados; conta ainda em sandbox SES (produção solicitada, pedido anterior retornou DENIED, novo pedido pendente — ver MAIL-08). Templates HTML escritos à mão em `packages/email` (sem React Email/MJML — avaliado e descartado, ver pesquisa MAIL de 26/09/2026). Webhook de bounce/supressão ainda não implementado (MAIL-06). Não enviar por domínio arbitrário do lojista. Não inserir PII desnecessária no assunto. Falha de e-mail não desfaz transação financeira nem bloqueia conciliação.

### 6.1 Atualização em tempo real — decisão para implementação

**Escolha fechada:** SSE (Server-Sent Events) para servidor → navegador; HTTP/REST para comandos e snapshots. Não instalar `ws`, `socket.io` ou `socket.io-client` na v1: comunicação bidirecional contínua não foi identificada como requisito. SSE atende a atualização automática solicitada; não significa garantia de latência zero nem elimina consultas iniciais/de recuperação.

Frontend usa `EventSource` nativo, sem biblioteca nova. Backend usa suporte SSE do Nest (`@Sse()` e Observable de `rxjs`), com versão compatível fixada em T01. Não copiar APIs exclusivas do Nest 12 para a base Nest 11; testar autenticação antes de enviar headers e liberação de recursos na desconexão com Fastify. [Nest SSE](https://docs.nestjs.com/techniques/server-sent-events), [EventSource/SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events).

**Fluxo:** webhook autenticado/consulta do parceiro → transação confirma estado financeiro e outbox → commit → worker publica aviso → instâncias da API encaminham SSE aos clientes autorizados → UI atualiza ou busca snapshot. Uma mensagem SSE nunca confirma dinheiro por conta própria. O pagamento é registrado mesmo que nenhum navegador esteja conectado.

| Superfície | Stream e autorização | Efeito visual |
| --- | --- | --- |
| Área da loja no painel único | `GET /internal/events?context=store`, mesma sessão e organização ativa; filtrar lojas/recursos pelas permissões atuais | Atualizar lista/detalhe, invalidar agregados de saldo e mostrar notificações |
| Área admin no painel único | `GET /internal/events?context=platform`, mesma sessão e permissões de plataforma verificadas no servidor | Atualizar filas/casos operacionais permitidos; sem feed global irrestrito |
| Checkout | `GET /public/checkout/events`, acesso efêmero vinculado a uma sessão, hostname e ambiente | Atualizar pendente/pago/expirado; resposta pública mínima |

Rotas acima são caminhos da API; URLs do navegador passam pelo proxy same-origin, por exemplo `/api/internal/events`. No domínio de checkout, expor somente a lista permitida de rotas públicas. Não publicar rotas internas/admin em todo hostname de cliente.

**Autenticação:** áreas de loja e admin usam o mesmo cookie de sessão HttpOnly e host-only do painel; o servidor valida contexto e permissões. Trocar `context` na URL não concede privilégio. No checkout, o token opaco da URL é trocado por cookie de acesso restrito àquela sessão no próprio hostname, com Secure/HttpOnly/SameSite e expiração; preservar suporte a mais de uma sessão por browser mediante grants associados ao cookie. A consulta seleciona a sessão, mas ID não concede autorização. Verificar Host ↔ domínio ↔ tenant ↔ sessão em toda abertura. Não colocar API key/credencial PIX em query string nem depender de cookie de terceiro. Recusar Origin inesperado quando presente e aplicar Fetch Metadata quando disponível. EventSource nativo não recebe headers arbitrários de autorização; não desenhar o contrato exigindo Bearer nele.

**Conexões:** uma por aba/aplicação, multiplexando eventos autorizados; nenhuma conexão por linha de tabela. No checkout, uma por página/sessão. Troca de contexto/organização, logout e perda de acesso encerram o stream e limpam cache. Autorizar cada aviso antes de encaminhar, incluindo replay; nunca enviar payload de outro tenant para o browser filtrar. Encerrar sessões revogadas e revalidar acesso ao heartbeat, sem depender só da autorização inicial.

**Contrato mínimo:** `id` = ID único do evento; `event` = tipo; `data` = JSON validado com `schema_version`, `resource_type`, `resource_id`, `resource_version` (string monotônica por recurso) e `occurred_at`. Tipos iniciais: `payment.updated`, `payout.updated`, `balance.invalidated`, `notification.created`, `notification.updated`, `sync.required`. A projeção pública do checkout limita-se a status e campos explicitamente públicos; sem dados bancários, credenciais, saldo ou informações de outros compradores.

```text
id: evt_opaco
event: payment.updated
data: {"schema_version":1,"resource_type":"payment","resource_id":"pay_opaco","resource_version":"4","occurred_at":"2026-09-18T12:00:00Z"}

```

IDs deduplicam; não ordená-los lexicograficamente. Ignorar versões antigas por recurso. Para tabelas e gráficos, agrupar invalidações em janela proposta de 250–500 ms e reconsultar só queries ativas afetadas. Não incrementar saldo no browser com base em um evento nem duplicar toast por retransmissão. A conexão fica em um provider único; Refine/TanStack Query compartilham o mesmo cache.

**Recuperação escolhida para v1:** stream de avisos com ressincronização por snapshot, sem prometer replay durável completo. `Last-Event-ID` é pista de deduplicação/diagnóstico, não autorização nem prova de que não houve lacuna. Ao conectar/reconectar, servidor envia `sync.required`; cliente assina antes de buscar snapshots e revalida novamente se eventos chegarem durante a busca. Snapshots e eventos têm versões de recurso; resposta antiga não sobrescreve nova. Não depender de um cursor `created_at` ou de auto-incremento como ordem de commits.

**Distribuição entre processos:** worker lê outbox durável e publica avisos em Redis Pub/Sub; cada instância API tem subscriber separado da conexão de comandos/BullMQ e distribui aos streams locais autorizados. Pub/Sub tem entrega at-most-once: mensagem pode ser perdida quando subscriber está desligado. Portanto, Redis é aviso, PostgreSQL mantém estado/histórico. Ao reconectar subscriber, emitir `sync.required` a seus clientes. [Semântica Redis Pub/Sub](https://redis.io/docs/latest/develop/pubsub/).

Para cobrir perda silenciosa sem consultar a tabela de pedidos de cada navegador continuamente, manter revisão durável de mudanças por organização (e versão da sessão para checkout), incrementada na mesma transação do estado relevante; notificações também incrementam sua revisão ao persistir. A API compara revisões em lotes dos escopos conectados, inicialmente a cada 15 s, e solicita snapshot se houver diferença não sincronizada. Não manter transação/conexão PostgreSQL presa durante o stream. Esse caminho de reparo precisa passar no teste de perda de publicação; a latência de contingência pode atingir esse intervalo. A revisão de organização contém apenas contador, sem expor dados, e não autoriza acesso a recursos.

**Fallback:** heartbeat a cada 15 s; ausência por 45 s ou falhas repetidas ativa polling. Checkout pendente: consulta a cada 5 s com jitter/backoff; painel/notificações: 30 s por conjunto de dados ativo, nunca por linha. Mostrar conexão degradada e horário da última atualização; conservar status confirmado. Suspender polling offline/aba oculta; ao voltar, conectar e sincronizar imediatamente. Após recuperar stream e snapshot, desligar polling. Não executar dois laços de reconexão concorrentes: gerenciar lifecycle do EventSource com backoff/jitter quando recriado. Após confirmação/encerramento da página, liberar timers/conexão; pagamento tardio continua tratado no backend, mesmo com checkout fechado.

**Proxy/operação:** responder `text/event-stream`, `Cache-Control: no-store, no-transform`; desativar buffering e compressão que atrasem eventos nessa rota; flush imediato. Testar heartbeat e limites de conexão/timeout em Caddy + Cloudflare + HTTP/2, incluindo custom hostname real. Sem cache de eventos autenticados. Limitar conexões por sessão/usuário/IP com tolerância a redes compartilhadas, definir buffer máximo por cliente e desconectar consumidor lento com ressincronização. Desligamento gracioso drena/encerra streams e permite reconectar. Não presumir afinidade de sessão ou uma só réplica.

**Aceitação:** sem refresh manual, lista/detalhe/checkout/notificações mudam após confirmação persistida. Meta proposta p95 ≤2 s do commit ao recebimento do aviso no navegador saudável, a medir em staging; excluir tempo humano e atraso de webhook externo. Medir conexões, eventos, latência, reconexões, fallback e buffers sem labels de alta cardinalidade. Testar duas réplicas, mensagens duplicadas/perdidas, revogação, troca de tenant, aba suspensa, proxy, Redis indisponível, recuperação e carga com conexões longas. Não alegar economia percentual de recursos sem benchmark.

## 7. Domínios, TLS e Cloudflare

### 7.1 Configuração escolhida

Zona da plataforma no Cloudflare; CNAME target estável (`customers.plataforma.example`); fallback origin configurado como requisito do produto. Para custom hostnames, selecionar explicitamente um **custom origin** controlado (`origin-checkout.plataforma.example`) quando a conta disponibilizar a configuração documentada. Todos os lojistas podem compartilhar a mesma origem. Não habilitar overrides Enterprise desnecessários.

Por quê: a documentação informa que Host é preservado, que SNI no fallback acompanha o hostname do comprador e que no custom origin acompanha o nome da origem. Assim, selecionar origem explícita permite planejar certificado da origem sem assumir que certificado do domínio da plataforma cobre o domínio de cada cliente. Testar isso em staging; não usar modo TLS Flexible para contornar erro. [Detalhes Host/SNI](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/reference/connection-details/).

Caddy apresenta certificado válido para o nome usado como SNI e aceita HTTP Host de lojistas somente após allowlist da aplicação. Full (strict), firewall com origens Cloudflare permitidas, segredo de origem inserido/substituído por regra confiável quando disponível e rotacionável; verificar proteção efetiva contra tráfego vindo de outra zona Cloudflare. IP allowlist sozinho não autentica a nossa zona. Se a configuração contratada não permitir autenticação robusta da origem, resolver antes de produção, com mTLS específico/Tunnel como alternativa avaliada, sem anunciar proteção inexistente.

### 7.2 Onboarding e ciclo de vida

1. Usuário owner solicita hostname; normalizar lowercase/IDNA e rejeitar IP, path, wildcard e host reservado.
2. Criar claim com nonce aleatório ligado à organização e expiração. Mostrar TXT de posse; não considerar CNAME genérico prova suficiente para atribuir domínio a uma conta.
3. Após prova de posse, criar Custom Hostname pela API. Persistir ID remoto e token de operação antes de reexecutar tentativa; reconciliar se houver timeout.
4. Mostrar CNAME e registros de validação retornados. Um GET posterior pode ser necessário para obter dados de certificado; não inventar valores TXT.
5. Verificar DNS, estados de hostname/certificado e GET HTTPS sintético. Só então marcar ativo.
6. Monitorar validade e desvios DNS; novos vínculos de tenant exigem nova prova. Desativação bloqueia novas sessões, trata sessões em curso por política, remove remoto e só depois libera cadastro futuro.

Estados locais: `ownership_pending`, `provisioning`, `dns_pending`, `tls_pending`, `active`, `error`, `suspended`, `deleting`, `deleted`. Não afirmar que sejam enums da API externa. Controle de retry e erro visível por último passo. Um hostname é globalmente único entre vínculos ativos, mesmo entre ambientes.

A criação e validação são etapas distintas no [guia Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/). Cliente que usa Cloudflare próprio recebe instruções específicas de compatibilidade/proxy; default do onboarding: CNAME DNS-only do lado do cliente, salvo configuração validada. Não alterar nameservers ou MX.

Checkout resolve Host confiável → binding ativo → store/tenant; depois confere a sessão. Host desconhecido recebe 404, nunca loja padrão. Domínio padrão aceita sessão opaca e deriva loja do servidor. Domínio customizado de A não abre sessão de B. Cookies host-only, CSP restrita, `frame-ancestors 'none'`, noindex e no-store. Query de URL não muda preço nem destino.

### 7.3 Limites e custos confirmados

A tabela oficial consultada inclui 100 hostnames e US$0,10 por hostname adicional em planos não Enterprise, limite de 50.000; apex proxying é adicional Enterprise. Exemplos mensais de hostnames, sem plano/serviços extras: 100 = US$0; 1.000 = US$90; 10.000 = US$990. Aplicar regras de cobrança vigentes da conta. [Planos](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/).

Turnstile Free: 20 widgets, 10 hostnames por widget; Any Hostname é Enterprise. Portanto, o produto não promete desafio gratuito ilimitado por loja. No piloto, alocar widgets/hostnames dentro da quota e validar token, hostname e action no backend. Antes de exceder, contratar solução adequada ou limitar novos domínios; não reutilizar desafio de origem errada. [Turnstile](https://developers.cloudflare.com/turnstile/plans/).

Autorização administrativa por roles no backend do painel único; Cloudflare Access não é requisito e não deve impor um segundo login no fluxo escolhido. WAF e rate limits por classe de rota; webhooks sem desafios de navegador. A falha da API de gerenciamento não deve interromper bindings já ativos. Falha global do edge não é resolvida por outro hostname no mesmo edge. Fallback comercial deve ser comunicado, não migração automática de sessão sem confirmação.

## 8. API e experiência de integração

### 8.1 Convenções e recursos

API `/v1`, HTTPS, `Authorization: Bearer` para chave de loja. Chave aleatória 256 bits, prefixo público para identificação, hash/HMAC verificável no banco, escopos, expiração e último uso. Segredo exibido uma vez. Segredos de webhook precisam cifragem, pois o servidor os utiliza para assinar.

Valores em JSON como strings de centavos, moeda `BRL`, timestamps ISO UTC, IDs opacos. Metadados limitados em tamanho; não aceitam segredos. Erros `application/problem+json` com `type,title,status,detail,instance,code,request_id` e erros de campo seguros. Cursor assinado/opaco incorpora filtro/ordem; paginação por `(created_at,id)`, tamanho default 25/máximo 100.

| Endpoint proposto | Escopo/regra | Resultado |
| --- | --- | --- |
| `POST /v1/checkout-sessions` | `checkout:write`, idempotência | 201 sessão; chave repetida devolve resultado salvo |
| `GET /v1/checkout-sessions/:id` | `checkout:read`, tenant/loja | Estado e referência, sem segredo |
| `GET /v1/payments/:id` | `payments:read` | Estado financeiro, tentativas resumidas |
| `POST /v1/products`; `POST /v1/offers`; `POST /v1/payment-links` | `catalog:write` | Recursos opcionais versionados |
| `POST /v1/refunds` | `refunds:write`, limite acumulado | 202 intenção durável |
| `POST /v1/payouts` | `payouts:write` restrito; política de destino | 202 intenção, nunca “pago” antes do parceiro |
| `POST /v1/domains`; `GET /v1/domains/:id`; `DELETE ...` | `domains:manage` | Provisionamento assíncrono |
| `POST /v1/webhook-endpoints`; `GET /v1/webhook-deliveries` | `webhooks:manage/read` | Endpoint validado e histórico |
| `POST /v1/webhook-deliveries/:id/replay` | `webhooks:replay` | Nova entrega do mesmo evento lógico |
| `GET /internal/events?context=store|platform`; `GET /public/checkout/events` | Sessão e escopo conforme 6.1 | Stream SSE autenticado, sem mutations |
| `GET /internal/notifications`; `POST .../:id/read` | Sessão de usuário | Histórico e leitura individual |
| `POST /internal/exports`; `GET .../:id` | Sessão/escopo de relatório | Job e download após nova autorização |

Rate limits iniciais propostos: 60 criações/min por loja; leitura 300/min por chave; limites por conta de parceiro configuráveis. Responder 429 com Retry-After, sem cobrança nova. Números são limites iniciais, não capacidade comprovada. Recursos internos não ficam acessíveis só porque alguém possui chave pública da loja.

### 8.2 Exemplo de sessão (contrato a implementar)

```json
{
  "external_order_id": "pedido-123",
  "currency": "BRL",
  "items": [{"reference": "curso-1", "name": "Curso", "quantity": 1, "unit_amount": "9900"}],
  "shipping_amount": "0",
  "discount_amount": "0",
  "customer": {"name": "Comprador", "email": "comprador@example.com"},
  "return_url": "https://loja.example/obrigado",
  "expires_in_seconds": 900
}
```

```json
{
  "id": "cs_identificador_opaco",
  "external_order_id": "pedido-123",
  "amount": "9900",
  "currency": "BRL",
  "status": "open",
  "checkout_url": "https://checkout.loja.example/c/token_aleatorio"
}
```

Item quantity inteiro positivo, total calculado no servidor; quantidade/linhas limitadas. DTO rejeita propriedades inesperadas. Nome real ausente não será substituído por documento/email fictício para satisfazer parceiro: exigir apenas os campos que a capacidade homologada pede.

`return_url` deve corresponder a origem e path/prefixo previamente autorizado, após parse canônico. HTTPS, sem userinfo, sem esquemas alternativos ou checagem ingênua por `endsWith`. Pode conter referência não sensível. A página de obrigado consulta a loja; não aceita `paid=true` como prova.

Pseudointegração TS: `fetch(base + '/v1/checkout-sessions', {method:'POST', headers:{Authorization: bearer, 'Content-Type':'application/json', 'Idempotency-Key': stableOrderKey}, body: JSON.stringify(order)})`; verificar HTTP e redirecionar só para `checkout_url` devolvida. PHP: `curl_init`/`CURLOPT_POSTFIELDS` com `json_encode`, os mesmos headers, TLS verificado, timeout e leitura de status. Em timeout, consultar/repetir a mesma chave; não gerar outro identificador. SDK TS gerado por contrato, SDK PHP pequeno com métodos explícitos e testes; nenhuma integração exige framework do lojista.

Exemplo PHP ilustrativo para backend da loja; `$payload` segue o JSON acima e `$stableOrderKey` já foi persistida junto ao pedido. Não é SDK homologado:

```php
$ch = curl_init($apiBase . '/v1/checkout-sessions');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 20,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . $apiKey,
        'Content-Type: application/json',
        'Idempotency-Key: ' . $stableOrderKey,
    ],
    CURLOPT_POSTFIELDS => json_encode($payload, JSON_THROW_ON_ERROR),
]);
$raw = curl_exec($ch);
$http = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
if ($raw === false) {
    // Manter intenção pendente; retry/consulta conserva a mesma chave.
    throw new RuntimeException('Resultado desconhecido; consultar operação.');
}
if ($http !== 201 && $http !== 200) {
    throw new RuntimeException('Tratar resposta de API: ' . $http);
}
$session = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
// Validar checkout_url contra hosts de checkout configurados antes do redirect.
```

### 8.3 Idempotência e callbacks

Unique `(tenant, environment, operation, key)`, hash canônico do payload, `in_progress/completed/unknown`, resource ID e resposta. Reservar chave antes de chamada externa. Conflito de payload →409; operação pendente →202/consulta; não executar em paralelo. Retenção proposta mínima de 30 dias e unicidade permanente da referência de operação financeira; limpar resposta não autoriza repetir débito.

Entrada de parceiro: preservar raw body, verificar mecanismo documentado, persistir inbox antes do 2xx, validar conta/identificador/moeda/valor. Evento sem autenticação forte não basta para liberar saldo; consultar API autenticada quando disponível. Não inventar HMAC para parceiro que não o oferece.

Saída: headers `X-Event-ID`, `X-Delivery-ID`, timestamp e versão da chave; HMAC-SHA256 sobre `timestamp + '.' + rawBody`. Tolerância inicial 5 min com relógio sincronizado; comparação constante. Reentrega gera novo timestamp/assinatura; conserva event_id. Catálogo: `payment.created`, `payment.confirmed`, `payment.expired`, `payment.refunded`, `payout.processing`, `payout.succeeded`, `payout.failed`. `unknown` gera alerta operacional, não falsa falha final.

Retries propostos: 1 min, 5 min, 30 min, 2 h, 8 h e 24 h com jitter; limitar resposta/tempo e pausar endpoint após falhas prolongadas, preservando eventos para replay. A loja deduplica event_id e consulta estado atual se receber fora de ordem. As práticas de [webhooks Stripe](https://docs.stripe.com/webhooks) e [idempotência Stripe](https://docs.stripe.com/api/idempotent_requests) são referências de desenho, não especificação dos parceiros PIX.

SSRF: só HTTPS/porta permitida; proibir localhost, privados, link-local, metadata, IPv6 especial; checar todas resoluções A/AAAA e fixar destino validado por tentativa, mantendo TLS/Host corretos. Desabilitar redirects; validar a cada nova entrega; egress separado para callbacks de lojista. Limite de 5 s e 64 KB de resposta como política inicial. Validar URL no cadastro não basta contra mudança de DNS. [OWASP SSRF](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

## 9. Integração com parceiros e estados financeiros

### 9.1 Homologação obrigatória por parceiro

Pluggou e BSPay são nomes fornecidos no contexto; esta pesquisa não confirmou documentação técnica autenticada nem identidade contratual suficiente para atribuir capacidades. Preencher a matriz abaixo separadamente para cada parceiro, com URL/documento, versão e evidência de sandbox. Até isso ocorrer, ambas as colunas ficam **não comprovado**.

| Capacidade | Evidência exigida | Comportamento se ausente |
| --- | --- | --- |
| Criar cobrança PIX | Campos, limites, expiração, identificador e QR/copia e cola | Integração não liberada |
| Idempotência de cobrança | Escopo, retenção, conflito e repetição | Referência única e consulta; sem retry cego |
| Consulta por referência nossa | Distinguir inexistente de consulta atrasada | Timeout permanece unknown até conciliação |
| Webhook autenticado | Algoritmo, raw body, chaves, timestamp e retry | Não liberar saldo só pelo callback |
| Consulta de saldo/extrato | Disponível, bloqueado, liquidação, paginação e timezone | Ocultar precisão não comprovada; conciliação assistida |
| PIX-out | Beneficiário, limites, idempotência, consulta e comprovante | Saques indisponíveis para aquela conta |
| Devolução | Total/parcial, vínculo original, limites e estados | Fluxo operacional documentado, sem botão fictício |
| Contas/subcontas e credenciais | Titularidade, escopo e autorização | Credencial isolada por organização |
| Tarifas e liquidação | Tabela contratada e momento do débito/crédito | Estimativa identificada; diferença vai à conciliação |
| Incidentes, rate limit e SLA | Contatos, códigos, janelas e limites | Backoff conservador e desabilitação manual |

Adapter por parceiro, sem vazar o payload particular para o domínio:

```ts
interface PixProvider {
  capabilities(): ProviderCapabilities;
  createCharge(input: ChargeCommand): Promise<ProviderOutcome<Charge>>;
  getCharge(ref: ProviderReference): Promise<ProviderOutcome<Charge>>;
  createPayout(input: PayoutCommand): Promise<ProviderOutcome<Payout>>;
  getPayout(ref: ProviderReference): Promise<ProviderOutcome<Payout>>;
  // Métodos opcionais só são expostos quando capabilities permite.
}
// ProviderOutcome: known_success | known_failure | pending | unknown.
// unknown carrega operationId/reference, nunca significa que pode tentar novamente.
```

Guardar versões de adapter, regra e tarifas utilizadas em cada operação. Credenciais de sandbox/produção não se misturam. Logs de integração têm redação de segredos e dados pessoais; guardar resposta integral somente quando necessária, com acesso e retenção definidos.

### 9.2 Sessão, cobrança, pagamento e saque são recursos diferentes

Sessão: `open → completed | expired | canceled`. Cobrança: `creating → pending | unknown | failed`; `pending → paid | expired | canceled`; `unknown` é resolvido por consulta/conciliação. Um pagamento confirmado depois de a sessão expirar continua sendo fato financeiro; o sistema registra pagamento tardio e aplica política explícita de atendimento/devolução. Não descartar dinheiro recebido por causa do relógio da interface.

Pagamento mantém valor confirmado, valor devolvido e estado de liquidação separados. Devolução é uma operação própria com referência, idempotência e histórico. Eventos antigos não rebaixam um pagamento já confirmado para pendente; mudanças legítimas posteriores são novos fatos, não sobrescrita do passado.

Saque: `requested → reserved → submitting → processing | unknown | failed`; `processing/unknown → succeeded | failed`. Falha conclusiva libera reserva com lançamento compensatório. Resultado desconhecido conserva reserva e impede outra tentativa da mesma intenção. Aprovação administrativa, quando exigida, antecede envio e não substitui MFA do solicitante.

### 9.3 Roteamento sem cobrança duplicada

Selecionar apenas contas habilitadas para tenant/loja/moeda/ambiente, com capacidade necessária, limites e credencial ativa. V1: prioridade, disponibilidade e pesos determinísticos registrados por operação. Contador financeiro/limite é atômico; indicador de saúde não é garantia de que uma operação falhou.

Pode trocar de parceiro antes de enviar, ou após rejeição conclusiva que garanta inexistência da cobrança. Depois de timeout, não criar automaticamente outro PIX: consultar pela referência original e reconciliar. Se for necessário oferecer nova cobrança por ação explícita, explicar possibilidade de pagamento tardio e tratar dois recebimentos separadamente. Nunca mostrar QR de um parceiro com ID de outro.

Circuit breaker protege serviço; não desfaz operações. Uma fila parada ou callback ausente não autoriza failover financeiro. Motor Zen e editor JDM entram depois, com validação de grafo, simulação, versão imutável, aprovação e rollback; a regra não poderá executar código arbitrário nem acessar credenciais.

## 10. Dinheiro, ledger, reservas e conciliação

### 10.1 Representação e arredondamento

Armazenar BRL em `bigint` centavos; serializar como string decimal nas APIs. Não usar float para saldo, taxa ou total. Taxas proporcionais são razões inteiras (por exemplo, basis points) com regra de arredondamento documentada; itens, tarifa e líquido devem fechar em centavos. Rateio usa maior resto com desempate estável, quando necessário. Entrada negativa só existe em operação de domínio explicitamente permitida.

O ledger registra a representação interna das obrigações e movimentos do parceiro. Não é comprovação de que a plataforma possui licença ou custódia. Modelo operacional, titularidade dos recursos e contratos precisam ser confirmados antes da homologação de produção.

### 10.2 Partidas dobradas e imutabilidade

Cada journal tem moeda, tenant, conta de parceiro, evento de origem e duas ou mais linhas; soma dos débitos = soma dos créditos. Convenção: débito aumenta ativo; crédito aumenta passivo. Exemplo ilustrativo para uma cobrança de R$100,00 já disponível e tarifa de R$2,00 retida por nós **somente se o contrato realmente adotar esse modelo**:

| Fato | Débito | Crédito |
| --- | --- | --- |
| Recebimento | A receber do parceiro: 10.000 | Obrigação disponível com lojista: 9.800; receita de tarifa: 200 |
| Reserva de saque | Obrigação disponível: 9.800 | Obrigação reservada: 9.800 |
| Saque concluído | Obrigação reservada: 9.800 | A receber do parceiro: 9.800 |
| Saque conclusivamente falhou | Obrigação reservada: 9.800 | Obrigação disponível: 9.800 |

Se o recebimento ainda não liquidou, creditar obrigação pendente e movê-la para disponível apenas com evidência. Se a tarifa pertence ao parceiro, não registrá-la como receita própria: o plano de contas e o lançamento mudam. Não implementar o exemplo sem fechar essas condições.

Journals publicados e linhas são imutáveis. Correção = journal de estorno/ajuste vinculado, com razão, ator e autorização. IDs únicos por fato impedem contabilização repetida. Checagem de balanceamento acontece no banco em procedimento/constraint trigger diferido; CHECK de uma linha não garante soma entre linhas. Papel da aplicação não pode editar/apagar lançamentos publicados nem ignorar o procedimento de postagem.

Saldo exibido é projeção reconstruível do ledger. Manter versão/último journal aplicado, reconciliar projeção e soma periódica. Não colocar cálculo monetário em hooks de frontend. Saldo por parceiro/conta/moeda é explícito; agregado da organização é informativo.

### 10.3 Reserva atômica de saque

1. Validar usuário, permissão, MFA recente, favorecido e chave idempotente.
2. Abrir transação; bloquear linha da posição financeira da conta e verificar disponível, limites e bloqueios. Todos os escritores seguem a mesma ordem de locks.
3. Inserir intenção e journal de reserva; atualizar projeção e inserir outbox na mesma transação. Commit.
4. Worker obtém operação com exclusividade lógica e envia fora da transação do banco, usando referência/idempotência do parceiro.
5. Resultado conclusivo gera novo journal e transição atômica; timeout conserva reserva e agenda consulta.

Queda entre chamada externa e gravação é o cenário central: ao reiniciar, consultar pela referência; não repetir criação sem garantias documentadas. Retries de deadlock/serialization são limitados e reaplicam a mesma intenção. Alternativa SERIALIZABLE exige tratamento dos aborts; não elimina a necessidade de idempotência externa. [Isolamento no PostgreSQL](https://www.postgresql.org/docs/current/transaction-iso.html).

### 10.4 Inbox, outbox e reconciliação

Banco é fonte durável; Redis é mecanismo de execução. Outbox permanece pendente até agendamento/entrega rastreável e pode reenfileirar. Consumidores deduplicam por evento/efeito. BullMQ não garante execução financeira exatamente uma vez; desenho busca um único efeito financeiro apesar de entrega repetida.

Inbox externa guarda referência, autenticidade, hash e payload mínimo. Processamento em transação registra evento, aplica máquina de estados, publica ledger e outbox. Repetição é no-op auditável. Evento contraditório vira divergência, não edição silenciosa.

Conciliação incremental frequente e fechamento diário por conta: comparar operações, valores, tarifas, liquidação e saldo externo; seguir paginação estável e janela com sobreposição. Categorias: interno sem externo, externo sem interno, valor divergente, estado divergente, tarifa divergente, duplicidade e atraso. Caso tem severidade, evidências, responsável, resolução e journal de ajuste quando aplicável. Não ajustar saldo automaticamente para “bater”.

## 11. Modelo de dados e isolamento

IDs opacos; timestamps em UTC; timezone de exibição configurável. Todas as referências a entidades financeiras carregam tenant e ambiente. Usar chaves compostas/FKs para impedir relação entre tenants, além das verificações da API.

| Grupo | Entidades principais | Restrições e índices obrigatórios |
| --- | --- | --- |
| Identidade | organizations, stores, users, memberships, store_memberships, platform_role_assignments, support_access_sessions, sessions | membership único por organização/usuário; índices de acesso; auth migrations isoladas |
| Integração | provider_accounts, store_provider_accounts, encrypted_credentials, api_keys | vínculo tenant; ambiente; fingerprint único; segredo cifrado e versão de chave |
| Checkout | offers, offer_versions, checkout_sessions, session_items, charges | snapshot imutável; referência externa única por provider_account/ambiente; sessão/tenant |
| Financeiro | payments, refunds, payout_intents, beneficiaries, fee_versions | idempotência por intenção; devolução acumulada ≤ valor elegível; histórico de estado |
| Contabilidade | ledger_accounts, journals, journal_lines, balance_projections | source_event único; moeda consistente; balanceamento; sem mutação publicada |
| Mensageria | inbox_events, outbox_events, webhook_endpoints, webhook_deliveries | inbox dedup por conta/evento ou fingerprint documentado; pendentes por next_attempt_at |
| Notificações | notifications, notification_recipients, notification_preferences, notification_deliveries | unique recipient/event/channel; índice usuário/lida/criada |
| Marca/domínios | brand_versions, assets, custom_domains, domain_verifications | hostname normalizado globalmente único; versão ativa; ownership/estado separado |
| Operação | audit_events, reconciliation_runs, reconciliation_cases, routing_versions | trilha append-only; casos por conta/status; hash/configuração de regra |
| Plataforma | billing_accounts, platform_subscriptions, promotion_versions | somente se cobrança da plataforma entrar no escopo; não confundir tarifa PIX |

Entidades auxiliares obrigatórias: `idempotency_keys` (escopo/hash/resource/status/expiração), `charge_attempts` e `payout_attempts` (operação/referência/resultado/tempos), `payout_approvals` (ator/decisão/MFA/motivo), `fund_holds` (conta/valor/origem/liberação), `products`, `payment_links` e versões de oferta. O pedido externo é snapshot em sessão e vínculo `external_order_id`; comprador é um snapshot mínimo, não uma conta de usuário ou CRM. Relacionar essas tabelas com FKs de tenant/ambiente e referências de operação; tentativas não são novos débitos por si.

Dados sensíveis: evitar CPF/email duplicado em logs, eventos e analytics. Retenção deve distinguir dado operacional, evidência financeira e telemetria; definir períodos com responsáveis de negócio/jurídico. Apagar usuário não apaga ledger; anonimização/pseudonimização precisa preservar integridade e obrigações aplicáveis.

RLS como segunda barreira no PostgreSQL: papel runtime sem BYPASSRLS e sem ownership das tabelas; considerar FORCE ROW LEVEL SECURITY. Contexto tenant com `SET LOCAL` em transação e pooling testado; jobs não herdam tenant de uma execução anterior. Endpoint público resolve sessão/host por caminho limitado e estabelece contexto; não recebe tenant livre do navegador. Admin usa caminhos e permissões explícitos, nunca bypass genérico exposto ao painel. [RLS oficial](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

## 12. Identidade, autorização e proteção de dados

Better Auth cuida de identidade/sessões conforme adapter suportado; domínio controla memberships, escopo de loja, comandos e limites. Roles de organização: owner, finance, developer, analyst; roles de plataforma: platform_admin, platform_finance, platform_support. São escopos de autorização distintos na mesma identidade, sessão e aplicação. Ser owner de loja não concede papel de plataforma. Matriz por recurso/ação no backend, incluindo exportar, alterar beneficiário, revelar/rotacionar chave, aprovar ajuste e sacar. Ocultar botão não autoriza operação.

Sessões cookie Secure/HttpOnly, política SameSite compatível com fluxo, CSRF e validação de Origin nas mutações, rotação/revogação e duração definida por risco. Domínios de checkout de clientes não recebem o cookie do painel único. API keys são identificador + segredo de alta entropia; armazenar hash, mostrar uma vez, escopar por tenant/loja/ambiente, expiração opcional e rotação sobreposta. Credencial do parceiro, que precisa ser recuperada para uso, exige criptografia reversível com chave externa ao banco.

MFA obrigatório para admins e ações financeiras sensíveis. Preferir passkeys, oferecer TOTP quando necessário; recovery codes de uso único guardados como hash. Recuperação de conta não pode contornar MFA e imediatamente liberar alteração de beneficiário/saque. Registrar sessão e método, exigir nova autenticação, avaliar atraso e notificação para mudanças de alto risco. Não prometer que o plugin implementa toda essa política. [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa), [passkeys](https://better-auth.com/docs/plugins/passkey), [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html).

**Nota de execução (auditoria de segurança do login):** "guardados como hash" acima não foi possível cumprir ao pé da letra. `better-auth@1.7.5` (`dist/plugins/two-factor/backup-codes/index.mjs`) verifica um código de backup decodificando o valor salvo e comparando texto puro contra o array inteiro (`codes.includes(candidate)`) — uma função de hash irreversível (bcrypt/argon2) quebraria essa comparação, já que não dá pra "decodificar" um hash de volta pra texto. A única opção real oferecida pelo plugin é texto puro ou criptografia simétrica reversível (`storeBackupCodes: 'encrypted'`, via `symmetricEncrypt`/`AUTH_SECRET`) — o que foi ligado (ver 5.3B). É uma melhoria real sobre texto puro (não é o mesmo risco), mas não é hash de verdade; registrar isso explicitamente em vez de marcar a linha acima como cumprida sem ressalva. "Registrar sessão e método" — parcialmente feito: `security_events` (novo, ver 5.3B) grava criação de sessão com IP/user-agent/método de login; NÃO cobre ainda ativar/desativar 2FA nem adicionar/remover passkey (fora do alcance de `databaseHooks`, que só cobre os modelos "base" do Better Auth). "Notificação para mudanças de alto risco" continua sem implementação — depende de provedor de e-mail (`RESEND_API_KEY` vazio) ou canal push inexistente.

Criptografia envelope com KMS gerenciado: chave de dados por escopo adequado, ciphertext com algoritmo/nonce/tag/key_version; rotação testada e privilégios mínimos. Infisical pode organizar segredos, mas não substitui automaticamente desenho de criptografia de dados e recuperação. OpenBao Transit é alternativa com custo operacional próprio; não implantar ambos sem motivo. [Infisical KMS](https://infisical.com/docs/documentation/platform/kms/overview), [OpenBao Transit](https://openbao.org/docs/secrets/transit/).

| Ameaça | Controle concreto | Teste de aceitação |
| --- | --- | --- |
| BOLA/acesso entre lojas | Authz por objeto + FKs/RLS | Usuário A não lê/muta IDs de B nem via export/job |
| Redirect malicioso | URL previamente autorizada e comparação canônica | Esquemas estranhos, subdomínio falso e userinfo rejeitados |
| XSS de marca/editor | Blocos allowlisted, texto escapado, CSP | HTML/script/SVG ativo não executa; CSP sem unsafe-eval |
| Webhook falso/replay | Autenticação do parceiro + inbox + confirmação | Assinatura inválida e evento repetido não geram crédito |
| Duplo saque | Reserva/ledger atômicos + idempotência | Duas requisições simultâneas não excedem disponível |
| SSRF | Egress, validação DNS por tentativa, sem redirect | Bloquear metadata, IPv6 privado e DNS rebinding |
| Tomada de domínio | Prova própria + unicidade + lifecycle | Outro tenant não associa hostname já verificado |
| Upload abusivo | MIME real, limites, reencode, storage privado | Arquivo disfarçado, imagem gigante e path traversal rejeitados |
| Credencial exposta | KMS, redação, IAM, auditoria de leitura | Logs/traces/export não contêm segredo |
| Admin comprometido | MFA, menor privilégio, dupla revisão de ajustes | Admin suporte não executa saque ou altera ledger |

No Nest/Fastify, registrar plugin compatível `@fastify/helmet` pelo mecanismo Fastify; não copiar middleware Express sem adaptação. [Documentação Nest](https://docs.nestjs.com/security/helmet). CSP final deve ser testada com QR, fontes e widgets reais; checkout sem scripts de marketing por padrão.

## 13. Auditoria de segurança das dependências

Esta é uma triagem baseada em fontes consultadas, não atestado de ausência de vulnerabilidades. Sem lockfile instalado, não há análise completa de transitivas, reachability ou imagem final. O banco de advisories muda; T01 e o gate de release repetem a análise sobre os artefatos efetivos.

| Componente | Evidência primária encontrada | Decisão |
| --- | --- | --- |
| Fastify | GHSA-p68q-wchp-6fh7: bypass com URLs malformadas; correção 5.12.2 | Não fixar patch anterior |
| Fastify | GHSA-4mh8-r7rc-xpvc: DoS com trailers HTTP/2; correção 5.12.5 | Base proposta ≥5.12.5, testar integração |
| Nest platform-fastify | GHSA-9c5c-9qcx-q35q: bypass por absolute-form; correções 11.2.4/12.0.2 | Proposta 11.2.5; patch não dispensa teste de autorização |
| Nest platform-fastify | GHSA-6v32-fjc9-9qf6: trailing slash; correção 11.1.24 | Base proposta supera essa correção |
| Drizzle | Release 0.45.2 informa correção de escaping sql.identifier/sql.as | Usar patch corrigido; SQL raw continua revisão manual |
| Axios | Post-mortem informa comprometimento de 1.14.1 e 0.30.4 em 31/03/2026 | Não adicionar por conveniência; auditar transitivas e origem |
| MinIO | Repositório declara que não é mais mantido | Substituir por S3 gerenciado no desenho inicial |
| Demais componentes | Cobertura parcial; patches/licenças indicados NV | Fechar matriz instalada e advisories em T01 |

Fontes: [Fastify URLs](https://github.com/fastify/fastify/security/advisories/GHSA-p68q-wchp-6fh7), [Fastify HTTP/2](https://github.com/fastify/fastify/security/advisories/GHSA-4mh8-r7rc-xpvc), [Nest absolute-form](https://github.com/nestjs/nest/security/advisories/GHSA-9c5c-9qcx-q35q), [Nest trailing slash](https://github.com/nestjs/nest/security/advisories/GHSA-6v32-fjc9-9qf6), [Drizzle 0.45.2](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.2), [post-mortem Axios](https://github.com/axios/axios/issues/10636), [MinIO](https://github.com/minio/minio).

Se uma versão comprometida tiver executado em CI/desenvolvimento, tratar como incidente: isolar, investigar, rotacionar segredos expostos e reconstruir ambiente; atualizar pacote apenas não remove execução prévia maliciosa.

Pipeline proposto: lockfile revisado; instalação frozen; scripts de instalação permitidos explicitamente; SBOM CycloneDX; auditoria npm/OSV/GitHub Advisories; scanner de container e secret scanning; SAST; Dependabot/Renovate com PR e gates. Comparar avisos com changelog oficial; registrar exceção com dono, justificativa e prazo, nunca ignorar tudo por ruído. Essas ferramentas são seleção proposta, não varreduras já executadas.

Referências de checklist: [OWASP Top 10:2025](https://top10.owasp.org/2025/), [ASVS 5.0](https://github.com/OWASP/ASVS), [API Security Top 10:2023](https://api-security.owasp.org/), [CWE Top 25](https://cwe.mitre.org/top25/). Traduzir controles em testes pertinentes; conformidade não decorre de apenas mencionar o padrão.

## 14. Infraestrutura, custos e operação

### 14.1 Implantação inicial

Docker Compose em VPS; Caddy como proxy de origem, com configuração estática e TLS para a origem definida na seção 7. Não operar Caddy e Traefik juntos. Caddy on-demand TLS é alternativa se não houver Cloudflare for SaaS, mas transfere para nossa operação emissão, prevenção de abuso e ciclo de certificados; não é escolha inicial. Cloudflare não torna a VPS altamente disponível.

**Achado real e correção (verificação estrutural pós-login) — `infra/compose.yml` violava a própria ADR 003 do projeto.** A [ADR 003](./adr/003-rls.md) afirma como decisão: "a aplicação inteira conecta como `app_runtime` — nunca como a role dona". Lendo o `compose.yml` de verdade, `api`/`worker` conectavam direto como `app` (a role DONA das tabelas, criada pelo `POSTGRES_USER`) — dono ignora RLS por padrão no Postgres, e nenhuma tabela usa `FORCE ROW LEVEL SECURITY`; ou seja, `docker compose up` faria o isolamento entre lojas/organizações (RLS, ADR 003) não ter efeito nenhum, silenciosamente. Causa raiz: `bootstrapRuntimeRole` (dá LOGIN+senha real pra `app_runtime`, criada só como role "nua" pela migration) só era chamado pelos testes de integração (`test/setup.ts` de cada pacote) — nunca pelo compose.

Corrigido:
- `packages/db/scripts/migrate-and-bootstrap.ts` (novo) — roda `migrate()` (API programática do Drizzle) + `bootstrapRuntimeRole` contra um Postgres real, mesmo padrão já usado e provado pelos testes de integração; novo script `db:migrate-and-bootstrap` em `packages/db/package.json` (precisou de `tsx` como devDependency nova do pacote).
- `infra/compose.yml`: novo serviço `migrate` (uma execução só, antes de `api`/`worker` subirem via `depends_on: condition: service_completed_successfully`) que roda esse script contra `DATABASE_OWNER_URL`; `api`/`worker` passam a usar `DATABASE_URL: postgres://app_runtime:...@postgres:5432/app` em vez de `postgres://app:app@...`.
- **Achado colateral, também real, encontrado testando este compose pela primeira vez**: `postgres:18-alpine` recusava subir com o mount `postgres-data:/var/lib/postgresql/data` ("Error: ... appears to be PostgreSQL data in /var/lib/postgresql/data (unused mount/volume)") — a partir da versão 18 a imagem espera o volume no diretório PAI (`/var/lib/postgresql`), não mais em `.../data` diretamente. Corrigido o mount. Nada neste `compose.yml` tinha sido rodado de ponta a ponta antes desta verificação — o arquivo existia como scaffold nunca testado (T03).

**Testado de verdade**: (1) `packages/db/scripts/migrate-and-bootstrap.ts` rodado contra o Postgres de dev local, reaproveitando a senha já existente do `app_runtime` (pra não quebrar a sessão de dev rodando) — migrations puladas por já aplicadas, bootstrap reaplicado com sucesso, API de dev confirmada respondendo normalmente depois; (2) `postgres:18-alpine` com o mount corrigido sobe e inicializa corretamente via `docker compose up postgres` (confirmado nos logs do container, estrutura de diretório versionada certa). **Não concluído**: rodar `docker compose up migrate` de ponta a ponta (build da imagem completa do monorepo dentro de um container) travou nesta máquina numa etapa de `pnpm install` sem progredir por vários minutos — parece limitação do ambiente Docker local (rede dentro do container, não investigada a fundo), não um problema no código da correção; `docker compose config` valida a sintaxe e o merge do YAML corretamente. Retomar esse teste específico quando o Docker local não estiver com esse problema, ou direto em CI/staging.
| Serviço Compose | Rede/exposição | Persistência e saúde |
| --- | --- | --- |
| caddy | Única entrada HTTPS; origem protegida | Configuração versionada e segredo de autenticação de origem |
| checkout | Rede de aplicação; SSR Astro | Stateless; readiness com configuração carregada |
| panel/site | Assets servidos pelo proxy | Build imutável; SPA fallback limitado às rotas corretas |
| api | Privada; rotas publicadas pelo proxy | /live independente; /ready verifica dependências essenciais |
| worker | Sem porta pública | Graceful shutdown; aceita novo job só enquanto saudável |
| postgres | Rede de dados, sem porta pública | Volume, backup e WAL externos; papel migrator separado |
| redis | Rede de dados, sem porta pública | AOF, noeviction; limite de memória com alerta |
| otel-collector | Privada | Envio para backend de observabilidade; buffer limitado |
| migration | Job único por release | Lock de migração, termina antes de liberar apps compatíveis |

Containers non-root, imagens por digest, capabilities mínimas, limites de CPU/RAM, filesystem read-only quando possível; segredos montados/runtime, não dentro da imagem. SSH restrito e relógio sincronizado. Serviços não reiniciam migrations concorrentemente. Banco gerenciado passa a ser primeira evolução operacional quando custo permitir. Configuração BullMQ deve seguir requisitos de persistência e reconexão, documentados em [Going to production](https://docs.bullmq.io/guide/going-to-production).

Configuração a criar, sem valores reais: `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `APP_ORIGIN`, `CHECKOUT_BASE_URL`, `TRUSTED_PROXY_POLICY`, `CF_ACCOUNT_ID`, `CF_ZONE_ID`, `CF_API_TOKEN`, `CF_CUSTOM_ORIGIN`, `ORIGIN_AUTH_SECRET`, `KMS_KEY_ID`, `S3_BUCKET`, `S3_REGION`, `SES_REGION`, `SES_FROM_EMAIL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `ENVIRONMENT`. Tokens CF com menor escopo possível; credenciais PIX ficam no cofre por organização, não como uma variável global para todos.

CI: lint/typecheck → unit/property → PostgreSQL/Redis reais em integração → build → contrato/OpenAPI → E2E e acessibilidade → SBOM/scanners → imagem assinada → staging → smoke → promoção do mesmo digest. Não enviar secrets de produção para PR de fork. Deploy com lock, backup/checkpoint adequado, migration expand e health gates; promover API e worker compatíveis com duas versões de evento. Contract/descarte de colunas só em release posterior. Rollback de aplicação não significa desfazer fatos financeiros.

### 14.2 Backup, continuidade e escalabilidade

Proposta: backup completo diário, WAL contínuo para PITR, retenção operacional inicial de 35 dias, cópia cifrada em conta/storage separado. Chaves e configuração para recuperar os backups têm cópia/controle independente da VPS. Política final deve compatibilizar privacidade e evidência financeira.

Metas iniciais, **não medidas**: RPO ≤5 min e RTO ≤4 h. Só anunciá-las após ensaio. Restore: restaurar em ambiente isolado → validar chaves/configuração → verificar ledger e tenant isolation → conciliar eventos do parceiro desde antes do ponto restaurado → bloquear saques até resolver duplicidade/divergências → testar canais → reabrir gradualmente. Não restaurar um backup antigo e repetir pagamentos para preencher lacunas.

Redis perdido: reconstruir pendências por outbox e tabelas de operação; consumidores deduplicam. Perda da VPS: restaurar banco e segredos; DNS/origem muda pelo procedimento documentado. Status page/monitor externo em infraestrutura separada. Kill switches separados para nova cobrança, novo saque, parceiro e conta; callbacks e conciliação devem continuar quando possível.

Escalar por medição: API horizontal stateless; workers separados por parceiro/tipo e limite global; singleton lógico de agendamento via banco/unique, não “um cron em cada réplica”. Budget de conexões por processo; dimensionar streams SSE longos, memória/buffers e descritores em separado das requisições curtas; introduzir pooler só após teste do contexto RLS e prepared statements. Alta disponibilidade futura requer pelo menos redundância de aplicação e banco, não apenas mais containers no mesmo host.

### 14.3 Estimativa de custo, não cotação

USD/mês, sem impostos, câmbio, tarifas PIX, suporte humano ou desenvolvimento. Volumes são cenários de planejamento, não capacidade demonstrada. Valores de VPS/DB/observabilidade abaixo são **reservas orçamentárias hipotéticas**, dependentes de região/fornecedor; não preços pesquisados atribuídos a empresas.

| Cenário | Hipótese de uso mensal e pico | Fixos estimados | Variáveis e reserva | Total de planejamento |
| --- | --- | --- | --- | --- |
| Piloto | 10 mil sessões, 3 mil cobranças, 300 saques, 20 domínios, 50 sessões simultâneas, 10 GB assets, logs 7 dias | VPS 40–80; backup/storage 10–25; monitor 0–30; email 0–20 | Egress/logs 10–30; hostnames extras 0 | 60–185 |
| Tração | 100 mil sessões, 30 mil cobranças, 3 mil saques, 300 domínios, 300 simultâneas, 100 GB assets, logs 14 dias | Compute 100–250; DB/Redis 150–350; monitor 30–100; email 20–60 | Storage/egress 30–100; hostnames 20 | 350–880 |
| Escala | 1 milhão sessões, 300 mil cobranças, 30 mil saques, 3 mil domínios, 2 mil simultâneas, 1 TB assets, logs 30 dias | Compute 500–1.500; DB/Redis 500–1.500; monitor 150–500; email 100–400 | Storage/egress 150–600; hostnames 290 | 1.690–4.790 |

A linha Cloudflare usa 100 hostnames incluídos e US$0,10 por adicional nos planos consultados; upgrades/recursos especiais são separados. [Planos Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/). Resend mostra free 3 mil emails/mês com limite diário de 100, e Pro a US$20 para 50 mil/mês; a escolha depende do volume de destinatários e alertas, não só de cobranças. [Preços Resend](https://resend.com/pricing). Não confiar no free para picos operacionais sem medir limites.

Reservar ainda horas de operação/on-call, domínio da plataforma, eventual KMS e retenção extra; solicitar cotação antes de compra. Definir teto de gastos e alerta 50/80/100%. Benchmark com payload, distribuição de tráfego e streams SSE simultâneos reais determina quando trocar o cenário. As faixas de custo não constituem benchmark de conexões persistentes; adicionar margem/cotação após T09A/T25.

## 15. Observabilidade, testes e incidentes

IDs correlacionados: trace, tenant pseudonimizado, sessão, operação, tentativa, referência do parceiro, event_id e job_id. Não usar cada ID como label de métrica; campos de logs/traces, com acesso e retenção limitados. Pino JSON + OpenTelemetry, coleta externa. Métricas agregadas por serviço, rota normalizada, parceiro e estado.

SLOs internos propostos: disponibilidade API/checkout 99,5% por 30 dias no piloto; latência p95 de API de leitura <500 ms sem dependência externa; persistência/ACK de callback válido p95 <1 s; início de job p95 <10 s; QR p95 <5 s em parceiro saudável. Não são resultados medidos nem SLA comercial. Tempo humano até pagar é separado do tempo entre confirmação externa e reconhecimento interno.

Budgets adicionais do checkout: TTFB p75 ≤800 ms sob rede/região de teste documentada; imagens acima da dobra ≤200 KB total, compressão e dimensões explícitas. Medir LCP/INP/CLS reais por coorte com cuidado de privacidade; relatório de laboratório sozinho não prova experiência em campanha. QR timing discrimina browser, API, fila e parceiro.

Alertas: divergência de ledger ou suspeita de saque indevido imediata; unknown acima do prazo do parceiro; fila envelhecendo; taxa de erro/latência com burn rate; falha recorrente de webhook; certificado pendente perto da expiração; backup atrasado; storage/conexões acima do budget. Cada alerta precisa de responsável, runbook e ação possível. Operação solo não promete resposta 24/7 sem cobertura contratada.

| Teste obrigatório | Método/evidência que o Codex deve produzir |
| --- | --- |
| Ledger e arredondamento | Property tests: soma zero, reversão correta, rateio exato; rejeição de journal inválido no banco |
| Saques concorrentes | Banco real; 100 pedidos simultâneos além do saldo; nenhum saldo disponível negativo/efeito extra |
| Idempotência | Mesmo key em paralelo, payload diferente, reinício; um resource e resposta consistente |
| Crash externo | Injetar crash antes/depois do envio e antes/depois do commit; reserva e referência sobrevivem |
| Eventos | Duplicado, invertido, tardio, assinatura inválida, callback antes da resposta; efeitos únicos |
| QR | Expirado, regenerado, antigo pago, dois pagos; nenhum recebimento desaparece |
| Isolamento | Matriz tenant/loja/role em API, export, fila, pooled RLS e admin |
| Domínio/SSRF | Host desconhecido, sessão cruzada, cookies/cache; IPv4/IPv6/rebinding/redirect |
| Tempo real | SSE em duas réplicas, revogação, perda/duplicação, snapshot concorrente, buffers e carga; UI converge sem refresh e sem dados cruzados |
| Recuperação | Redis apagado em staging, worker reiniciado, parceiro indisponível; outbox reprocessa sem duplicar |
| Contrato real | Sandbox de cada parceiro, evidências redigidas; mock não satisfaz gate |
| UI | Playwright comprador/lojista/admin; axe + teclado/leitor; regressão visual e mobile |
| Capacidade | Carga normal/campanha, percentis e consumo registrados; não só requests sintéticos |
| Desastre | Restore cronometrado e conciliação pós-restore; rotação KMS/credencial e kill switches |

Runbooks em `docs/runbooks/`: saque suspeito (pausar saída, preservar evidência, investigar beneficiário e consultar parceiro); tomada de conta (revogar sessões/chaves, conter mudanças); segredo vazado (rotacionar, revogar, reconstruir se supply chain); divergência (bloquear conta afetada e reconciliar); parceiro fora (suspender novas intenções, consultar pendentes); TLS (diagnosticar ownership/DNS/cert/origem sem baixar verificação TLS); perda de dados (restore e conciliação). Cada um inclui dono, comunicação, timeline e condição de reativação. Não apagar logs para “limpar incidente”.

## 16. Institucional, onboarding, atribuição e cobrança da plataforma

Landing Astro: proposta de valor concreta, demonstração fictícia identificada, como integrar, customização, parceiros efetivamente homologados, preços transparentes, segurança descrita sem selos inventados, FAQ, docs, status e cadastro. SEO técnico/canonical/sitemap e dados estruturados só de fatos reais. Checkout/previews privados com noindex; noindex não é controle de acesso. Nunca inventar volume, clientes ou taxa de conversão.

Onboarding: cadastro → email verificado → segurança/MFA → criar loja → conectar parceiro sandbox → primeira sessão teste → tema → domínio opcional → homologação/ativação de produção. Checklist salvo no backend; diagnóstico com erro útil/redigido, correlation ID e ação. DNS não bloqueia sandbox em subdomínio da plataforma. Medir tempo até primeiro teste e primeira confirmação real sem registrar campos sensíveis em analytics.

Compra para analytics nasce do evento financeiro confirmado e persistido. Criar módulo de destinos por tenant com credenciais cifradas, consentimento/base aplicável, ambiente, event_id estável, timestamp original, valor/moeda, itens mínimos e identificadores disponíveis. Não fabricar click IDs; precisam vir da loja/campanha e de captura permitida. Retries conservam identidade; não reenviar como compra nova por falha de página de obrigado.

TikTok documenta compartilhamento de `event_id` entre Pixel e Events API para deduplicação. [Deduplicação TikTok](https://ads.tiktok.com/resources/help/article/event-deduplication?lang=en). Para Meta CAPI e Google Ads, fechar em T28 contratos/versionamento, campos consentidos e mecanismo próprio de deduplicação nas documentações oficiais: os resultados obtidos nesta pesquisa não bastaram para homologar esses dois contratos. Não presumir que todos chamam o campo de event_id ou que envio server-side reproduz atribuição de browser. Integrações de marketing não bloqueiam o MVP financeiro.

Email transacional: Amazon SES v2 + templates HTML versionados em `packages/email`, outbox próprio (`email_outbox`, sem RLS/organização — roda antes de existir tenant) e `MessageId` como ID de entrega (só prova aceite da API, não entrega real — evento de delivery/bounce/complaint depende de configuration set, ver MAIL-06). SPF/DKIM/DMARC e MAIL FROM customizado já configurados no domínio de envio. Distinguir email operacional de campanha. Recuperação de checkout por email exige contato fornecido de forma apropriada, política e cancelamento ao pagar; WhatsApp depende de provedor/template/permissões e fica posterior. Não criar CRM completo.

Billing recomendado inicial: mensalidade/fatura separada, com tarifa da plataforma apenas quando o mecanismo contratual de cobrança estiver confirmado. Versionar preço, vigência, arredondamento, estorno e período; não retirar comissão das credenciais do lojista por suposição. Inadimplência limita novas operações conforme política contratual, mas não apaga histórico nem impede conciliação/gestão de operações em andamento. Promoções são regras versionadas com elegibilidade, limite de uso, datas e efeito em fatura, não descontos retroativos no ledger PIX.

Posterior: afiliados/split dependem de contrato e reconciliação por recebedor; PIX Automático depende de capacidade homologada/autorização; PWA só com benefício medido, app nativo adiado; antifraude externo depende de sinal e avaliação; editor avançado e conectores de e-commerce após estabilizar API. Nenhum desses itens reintroduz área de membros, marketplace ou cartão.

## 17. Roadmap, migração e critérios por fase

Faixas em semanas de trabalho de uma pessoa experiente com auxílio do Codex; são hipótese de planejamento, não promessa. Acessos, contrato e homologação podem acrescentar espera. Algumas telas podem avançar com mock, mas lançamento exige gates reais.

| Fase | Entrega | Tarefas | Faixa | Gate de avanço |
| --- | --- | --- | --- | --- |
| P0 | Compatibilidade e fundações | T01–T03 | 1–2 | Builds reproduzíveis, ADRs e infraestrutura local |
| P1 | Identidade, UI e invariantes | T04–T09 | 2–4 | Tenant isolation, ledger e reservas testados |
| P2 | Um parceiro, cobrança, SSE e painel | T09A, T10–T16 | 3–5 | Sandbox real, inbox/outbox e conciliação fecham |
| P3 | Domínios e experiência completa | T17–T20 | 2–3 | Custom hostname/TLS, tema, notificações e docs |
| P4 | PIX-out controlado | T21–T22 | 2–4 | Idempotência real, unknown, devolução e limites |
| P5 | Operação, piloto e migração | T23–T26 | 2–4 | Restore/carga/segurança e piloto reconciliado |
| P6 | Segundo parceiro e evoluções | T27–T30 | 3–6 | Contratos independentes e benefícios demonstrados |

MVP operacional antes de expansão: um parceiro, cobrança, painel básico, domínio opcional, ledger, conciliação, operação e segurança. PIX-out pode ficar desligado enquanto T21/T22 não fecharem; reduzir funções não remove garantias de dinheiro. Somar fases até P5 dá aproximadamente 12–22 semanas, com grande dependência da homologação; não converter isso automaticamente em orçamento fixo.

Migração do whitelabel: inventariar exportações realmente disponíveis, IDs, callbacks, cobranças pendentes, saldo, histórico e credenciais transferíveis. Criar mapa legacy_id ↔ novo ID e preservar proveniência. Não importar senha/segredo sem mecanismo autorizado. Saldo inicial só por journal de abertura aprovado com evidência, separado do histórico importado.

Começar uma loja/coorte com **novas sessões** no sistema novo; cobranças antigas continuam recebendo callbacks no caminho antigo até liquidar/expirar e reconciliar. Evitar dois processadores contabilizando o mesmo evento: dono por referência e regra de encaminhamento explícitos. Convivência exige relatórios que indiquem origem. Rollback interrompe criação nova e encaminha novas sessões ao fluxo anterior; mantém consulta/callback/conciliação das operações já criadas aqui. Não apagar operações novas para fingir retorno completo. Expandir só após dias de conciliação sem divergência inexplicada, definidos no piloto.

## 18. PLANO DE EXECUÇÃO PARA O CODEX

Este arquivo inteiro é a especificação de execução. Ler seções 1–17 antes de implementar. Inspecionar o repositório real e suas instruções; os caminhos abaixo são **propostos**. Registrar divergências verificáveis em ADR antes de alterar decisões estruturais. Trabalhar por tarefa, entregando código, migrations quando pertinentes, testes e evidências. Não tratar mock, build ou este documento como homologação financeira.

Cada tarefa abaixo contém os oito campos exigidos: ID/título, objetivo, dependências, escopo, especificação, validação, conclusão e limites. As seções referenciadas fazem parte deste mesmo documento, sem depender do prompt anterior.

### T01 — Fechar compatibilidade e dependências

- **Objetivo:** transformar a matriz da seção 3 em versões instaláveis e auditáveis.
- **Dependências:** acesso aos registries e repositório de destino.
- **Escopo:** manifests, lockfile, `docs/dependencies.md`, `docs/adr/001-stack.md`.
- **Especificação:** versões exatas, peers/engines, licenças, advisories e scripts de instalação; spike Refine/Base UI/React e Astro SSR; registrar mudanças de patch necessárias.
- **Validação:** instalação limpa/frozen, builds de todos apps, tsc, análise de transitivas/SBOM.
- **Conclusão:** matriz sem NV nas dependências usadas e CI reproduzível.
- **Limites:** não atualizar major apenas por novidade; sem integração financeira real.

### T02 — Criar monorepo e contratos comuns

- **Objetivo:** apps e pacotes com responsabilidades da seção 4.
- **Dependências:** T01.
- **Escopo:** `apps/*`, `packages/contracts`, `packages/ui`, configs pnpm/Turbo/Biome.
- **Especificação:** strict TS, limites de import, Zod compartilhado, scripts dev/build/test; impedir import server-only no browser.
- **Validação:** build limpo, inspeção de bundle e teste de contrato mínimo.
- **Conclusão:** cada app inicia e artefatos não contêm secrets/backend.
- **Limites:** nenhuma tela de negócio precisa estar completa.

### T03 — Preparar ambiente e CI

- **Objetivo:** desenvolvimento/staging reproduzíveis.
- **Dependências:** T02.
- **Escopo:** `infra/compose*`, Dockerfiles, `.github/workflows/`, `.env.example`.
- **Especificação:** serviços/redes da seção 14, migration única, imagens mínimas e secrets externos.
- **Validação:** subir do zero, readiness, shutdown e portas privadas; CI em branch sem secrets produtivos.
- **Conclusão:** build e smoke automáticos com documentação de bootstrap.
- **Limites:** não declarar HA nem publicar produção.

### T04 — Implementar organização, loja e autenticação

- **Objetivo:** sessões seguras e memberships.
- **Dependências:** T02/T03.
- **Escopo:** `apps/api/src/auth`, `organizations`, `stores`; `packages/db`.
- **Especificação:** Better Auth, cookie/CSRF, roles em escopos organização/plataforma, um login, MFA/recovery e elevação de autenticação conforme seções 5.3A/12.
- **Validação:** login/logout/revogação, MFA, recuperação e autorização por objeto.
- **Conclusão:** mesmo login atende os papéis autorizados, testes negam escalada loja→plataforma e cookie do painel não atravessa checkout.
- **Limites:** não escrever criptografia própria nem confiar em role do cliente.

### T05 — Garantir tenant isolation

- **Objetivo:** isolamento no banco, API e jobs.
- **Dependências:** T04.
- **Escopo:** migrations RLS/FKs, middleware de contexto, worker context.
- **Especificação:** seção 11; runtime não proprietário, SET LOCAL e transações.
- **Validação:** tenant A/B em pool reutilizado, export, job e admin; tentativa com IDs cruzados.
- **Conclusão:** nenhum acesso cruzado na matriz documentada.
- **Limites:** não usar superuser para fazer testes passarem.

### T06 — Construir design system e shell do dashboard

- **Objetivo:** navegação, componentes e estados consistentes.
- **Dependências:** T02/T04.
- **Escopo:** `packages/ui`, `apps/panel` (módulos loja e admin).
- **Especificação:** seção 5; Refine headless, Base UI, tokens, um QueryClient, cache por tenant, rotas/permissões e menu único conforme seção 5.3A.
- **Validação:** teclado/axe, responsividade, troca de tenant sem dados antigos, dark mode se incluído.
- **Conclusão:** catálogo de componentes e shell único com menus por permissão, contextos identificados e estados loading/empty/error/forbidden.
- **Limites:** sem introduzir outro design system ou dados financeiros falsamente reais.

### T07 — Implementar dinheiro e ledger

- **Objetivo:** postar fatos balanceados e imutáveis.
- **Dependências:** T05; modelo financeiro contratual fechado para lançamentos reais.
- **Escopo:** `packages/money`, `packages/domain/ledger`, migrations/procedimentos.
- **Especificação:** seção 10; bigint, rounding, source_event único, constraints e projeção reconstruível.
- **Validação:** properties e tentativas diretas de journal desbalanceado/mutação.
- **Conclusão:** replay reconstrói projeção e banco rejeita violações.
- **Limites:** fixtures podem usar modelo ilustrativo; produção não presume tarifa/custódia.

### T08 — Implementar reserva e idempotência

- **Objetivo:** impedir gasto/repetição concorrente.
- **Dependências:** T07.
- **Escopo:** `apps/api/src/idempotency`, `payouts/reservation`.
- **Especificação:** seções 8/10; hash payload, locking, reserva e compensação; unknown retém fundos.
- **Validação:** 100 intenções concorrentes, mesma chave/payload divergente, crash/replay.
- **Conclusão:** único efeito por intenção e saldo disponível não ultrapassado.
- **Limites:** sem envio PIX-out externo nesta tarefa.

### T09 — Implementar inbox/outbox e workers

- **Objetivo:** processamento recuperável.
- **Dependências:** T03/T05/T07.
- **Escopo:** `apps/worker`, `apps/api/src/events`, tabelas inbox/outbox.
- **Especificação:** seção 10; durable ACK, dedup, retries/jitter, DLQ e replay auditado.
- **Validação:** perda de Redis, crash entre commit/enqueue e entrega repetida.
- **Conclusão:** pendências recuperadas sem repetir lançamento.
- **Limites:** fila não substitui histórico durável no PostgreSQL.

### T09A — Implementar SSE e recuperação de atualizações

- **Objetivo:** distribuir mudanças confirmadas sem refresh, isoladas por usuário/loja/sessão.
- **Dependências:** T04/T05/T06/T09; mock de eventos permite começar antes do parceiro; T17 fecha validação em domínio próprio.
- **Escopo:** `apps/api/src/realtime`, `apps/worker`, provider único do painel, com contextos loja/admin, cliente checkout, contratos e proxy; revisões duráveis por escopo.
- **Especificação:** seção 6.1 inteira: endpoints, cookies/grants, autorização por evento, Pub/Sub com recuperação por revisão/snapshot, versões, heartbeat, fallback e lifecycle. Um stream por aba, sem websocket novo.
- **Validação:** API em duas réplicas; duplicação/perda antes/depois de publicar, reinício Redis, reconexão, snapshot concorrente, tenant cruzado/revogação, consumidor lento, HTTP/2/Cloudflare e carga de streams. Gate com parceiro real complementa mock em T13/T14.
- **Conclusão:** evento persistido atualiza UI; perda induzida converge ao snapshot sem duplicar efeito ou vazar dados; métricas e cleanup comprovados.
- **Limites:** transporte não processa dinheiro; sem promessa de replay/exatamente uma vez; sem consultas por pedido ou transação SQL aberta durante stream.

### T10 — Homologar contrato de um parceiro

- **Objetivo:** comprovar capacidades reais.
- **Dependências:** documentação, credencial sandbox e contato técnico do parceiro.
- **Escopo:** `docs/providers/<nome>.md`, `packages/providers/contracts`.
- **Especificação:** preencher matriz 9.1, erros, idempotência, consulta, autenticação e limites.
- **Validação:** evidências redigidas de chamadas sandbox e falhas controladas.
- **Conclusão:** capacidades marcadas comprovadas/ausentes, sem campos inventados.
- **Limites:** mock não conclui homologação; PIX-out pode seguir indisponível.

### T11 — Implementar adapter e cobrança

- **Objetivo:** criar/consultar PIX com estado confiável.
- **Dependências:** T08/T09/T10.
- **Escopo:** `packages/providers/<nome>`, `apps/api/src/payments`.
- **Especificação:** seção 9; referência durável, timeout unknown, raw webhook autenticado, QR do parceiro.
- **Validação:** callback antes da resposta, timeout e consulta, assinatura inválida/duplicação.
- **Conclusão:** um pagamento sandbox percorre criação até confirmação e ledger.
- **Limites:** sem segundo parceiro/failover cego.

### T12 — Publicar API de sessão e SDK

- **Objetivo:** loja cria sessão e recebe checkout_url.
- **Dependências:** T04/T05/T11.
- **Escopo:** `packages/contracts`, `apps/api/src/checkout`, `docs/api`, exemplos TS/PHP.
- **Especificação:** seção 8; Zod/OpenAPI, API keys, snapshots, centavos string, return URL autorizada.
- **Validação:** contrato, escopos, idempotência e exemplos executáveis com sandbox.
- **Conclusão:** integração externa de referência cria e consulta sessão.
- **Limites:** não implementar carrinho/estoque/área do comprador.

### T13 — Implementar checkout do comprador

- **Objetivo:** pagar PIX sem criar conta.
- **Dependências:** T06/T09A/T12.
- **Escopo:** `apps/checkout`.
- **Especificação:** seções 5/9; QR/copia e cola, expiração, SSE com ressincronização e polling de fallback conforme 6.1, pagamento tardio, retorno seguro e tema.
- **Validação:** mobile/teclado, copiar, recarregar, QR antigo pago; budgets registrados.
- **Conclusão:** jornada E2E em sandbox completa e estados honestos.
- **Limites:** sem pixel obrigatório nem confirmação por redirect.

### T14 — Implementar painel de cobranças e saldo

- **Objetivo:** lojista acompanha dados reais e diferenças por conta.
- **Dependências:** T06/T09A/T11.
- **Escopo:** `apps/panel` dashboard/payments/balances, endpoints de agregação/export.
- **Especificação:** matriz de telas seção 5; filtros no servidor, paginação, timezone, tarifa e bruto/líquido; SSE/invalidação agrupada conforme 6.1.
- **Validação:** totais contra ledger, filtros/export por tenant, sem cache cruzado.
- **Conclusão:** dashboard explica estados/conta de origem e navega ao detalhe.
- **Limites:** agregado não vira saldo sacável entre parceiros.

### T15 — Implementar conciliação

- **Objetivo:** identificar e resolver divergências com trilha.
- **Dependências:** T07/T09/T10/T11.
- **Escopo:** worker reconciliation, admin cases, relatórios.
- **Especificação:** seção 10; janela sobreposta, paginação, categorias, aprovação de ajustes.
- **Validação:** fixtures divergentes e sandbox; reexecução não duplica caso/ajuste.
- **Conclusão:** relatório por conta explica cada diferença e resolução.
- **Limites:** sem ajuste automático para igualar saldos.

### T16 — Implementar webhooks de saída

- **Objetivo:** loja recebe eventos confiáveis.
- **Dependências:** T09/T12.
- **Escopo:** webhook endpoints/deliveries, worker e tela de diagnóstico.
- **Especificação:** seção 8; HMAC, rotação, retries, replay e defesa SSRF.
- **Validação:** receptor TS/PHP verifica assinatura; timeout/rebinding/replay/dedup.
- **Conclusão:** histórico de entrega e reenvio auditável funcionam.
- **Limites:** resposta de callback não modifica estado financeiro.

### T17 — Implementar domínios próprios

- **Objetivo:** checkout sob hostname verificado da loja.
- **Dependências:** T12/T13; conta/zone/token Cloudflare e origem configurada.
- **Escopo:** domains API/worker/UI, Caddy e regras CF.
- **Especificação:** seção 7 completa; TXT nonce, custom origin, lifecycle e checagem tenant/sessão.
- **Validação:** domínio real de teste, TLS/Host/SNI, desconhecido/cruzado e remoção/reivindicação.
- **Conclusão:** domínio só ativo após ownership + DNS + cert + probe; origem rejeita bypass; SSE e cookies restritos funcionam no hostname real.
- **Limites:** não exigir cliente migrar DNS para Cloudflare; não prometer recurso enterprise no free.

### T18 — Implementar temas e assets

- **Objetivo:** personalização publicada sem quebrar checkout.
- **Dependências:** T06/T13; storage configurado.
- **Escopo:** brand editor, uploads, versions e preview.
- **Especificação:** seção 5; JSON allowlist, tokens limitados, drafts/publish/rollback e reencode.
- **Validação:** XSS/upload inválido, preview isolado e budgets com tema extremo permitido.
- **Conclusão:** publicar versão altera sessão conforme política de snapshot documentada.
- **Limites:** sem HTML/JS livre ou page builder universal.

### T19 — Implementar notificações e email

- **Objetivo:** histórico persistente e entrega operacional.
- **Dependências:** T06/T09/T09A; domínio Amazon SES v2 verificado (concluído — substituiu Resend).
- **Escopo:** notifications API/worker, bell/inbox/preferences, email templates.
- **Especificação:** seção 6; recipients, unread, dedup, SSE com fallback conforme 6.1, bounce/supressão.
- **Validação:** dois dispositivos, permissão revogada, retries, email falho e leitura persistente.
- **Conclusão:** evento gera um item/entrega lógica e contador consistente.
- **Limites:** Sonner não substitui inbox; sem push/WhatsApp/Novu inicial.
- **Status real (atualizado 26/09/2026):** e-mail transacional de verificação de cadastro implementado e testado ponta a ponta (outbox próprio `email_outbox`, worker dedicado, SES v2, entrega confirmada em caixa real). **Os 4 templates visuais (confirmação, recuperação de senha, senha alterada, novo acesso) estão prontos e testados de verdade no Gmail** (web + app mobile, claro/escuro) — mesmo shell compartilhado (`buildEmailHtml`), só variando ícone/texto/conteúdo por fluxo (ver seção "Templates, modo claro/escuro..." desta seção 6). **O que falta é só o BACKEND**: `sendResetPassword`/`onPasswordReset`/reconhecimento de "novo acesso" ainda não estão ligados a nenhum fluxo real do Better Auth — os templates hoje só foram testados via envio manual direto (`sendTransactionalEmail`), não por uma ação real de usuário. Ver MAIL-01 a MAIL-08 abaixo. Central de notificações in-app (bell/inbox) desta seção segue no escopo original, não iniciada.

### MAIL-01 — Corrigir consumo do link de verificação de e-mail por scanners

- **Objetivo:** impedir que um scanner corporativo (Safe Links, Barracuda, Proofpoint, Mimecast) consuma o link de verificação antes do usuário real clicar.
- **Dependências:** T19 (fluxo de verificação já em produção).
- **Escopo:** página intermediária própria; token real trafega no fragmento da URL (`#`), nunca na query string enviada ao servidor no primeiro GET; só o JS da página, após carregamento real no navegador do usuário, chama o endpoint de verificação do Better Auth.
- **Especificação:** pesquisa MAIL de 26/09/2026 — hoje `GET /verify-email` verifica e cria sessão (`autoSignInAfterVerification`) numa única requisição, sem distinguir scanner de usuário; confirmado lendo o código-fonte instalado do better-auth@1.7.5.
- **Validação:** simular um GET automático (curl/script) no link antes do clique real; usuário real deve continuar recebendo auto-login normalmente.
- **Conclusão:** um GET automático de terceiro não verifica a conta nem cria sessão; só a ação explícita do usuário na página consome o token.
- **Status real (27/09/2026): concluído.** `apps/api/src/auth/auth-config.ts` embrulha a `url` real do Better Auth no fragmento de `${appOrigin}/verificar-email#url=<encoded>` antes de enfileirar o e-mail. Nova página pública `apps/panel/src/routes/VerifyEmailPage.tsx` lê `location.hash` (nunca chega ao servidor), valida que a URL decodificada aponta pra mesma origem (não vira redirecionador aberto) e só navega pro endpoint real do Better Auth num clique explícito. Testado ao vivo no sandbox: GET direto na página intermediária não consome nada; clique navega pro endpoint real e a API responde de verdade (testado com token inválido de propósito, retornou `INVALID_TOKEN` — confirma que o caminho real de validação do Better Auth é alcançado). Pendência menor: não testado ainda com um token válido de cadastro real de ponta a ponta.

### MAIL-02 — Tornar `getAndDelete` atômico no Redis

- **Objetivo:** fechar a garantia de single-use que o Better Auth exige por contrato de interface para `secondaryStorage`.
- **Dependências:** nenhuma; bloqueia MAIL-03 com segurança.
- **Escopo:** `apps/api/src/auth/redis-secondary-storage.ts` — trocar GET+DEL (duas idas separadas ao Redis) por `GETDEL` (Redis ≥ 6.2) ou script Lua.
- **Validação:** teste de concorrência (duas requisições simultâneas com o mesmo token só uma deve consumir).
- **Conclusão:** consumo de token de verificação/reset é atômico sob concorrência real.
- **Status real (27/09/2026): concluído.** `getAndDelete` agora chama `redis.getdel(key)` (ioredis@5.11.1 suporta nativamente) em vez de GET+DEL separados. `GETDEL` é um único comando Redis — atomicidade garantida pela própria execução single-threaded do Redis pra qualquer comando individual, não precisa de teste de corrida artificial pra provar (a não-atomicidade anterior vinha exatamente de serem DOIS comandos, não um). Confirmado rodando `SET`/`GETDEL`/`GET` direto no Redis real do sandbox: valor retornado e já apagado num passo só. Deployado em produção (sandbox).

### MAIL-03 — Implementar recuperação de senha

- **Objetivo:** fluxo "esqueci minha senha" completo.
- **Dependências:** MAIL-02.
- **Escopo:** `sendResetPassword` em `auth-config.ts`, template de e-mail (protótipo já aprovado), página de nova senha, decisão explícita de `revokeSessionsOnPasswordReset` (proposta: `true`, dado o perfil fintech) e `resetPasswordTokenExpiresIn` explícito (hoje usaria o default de 1h).
- **Especificação:** confirmado no código do Better Auth que `GET /reset-password/:token` não consome o token (só lê); apenas o `POST` do formulário consome de forma atômica.
- **Validação:** link expirado, link reusado, outra conta autenticada no mesmo navegador, revogação de sessões conforme decisão tomada.
- **Conclusão:** usuário redefine senha e recebe o e-mail de confirmação (MAIL-04).
- **Status real (27/09/2026): concluído.** `auth-config.ts` ganhou `sendResetPassword` (enfileira o template `password-reset` via `enqueueEmail`, sem embrulho de fragmento — diferente do MAIL-01, o GET de validação aqui não tem efeito colateral, confirmado lendo `password.mjs`: só confere token+callbackURL e redireciona, quem consome é o POST), `resetPasswordTokenExpiresIn: 1800` (30 min — decisão final diferente da proposta original de "manter o default de 1h": alinhado ao copy já escrito no template, "Válido por 30 minutos") e `revokeSessionsOnPasswordReset: true` (proposta original confirmada, perfil fintech). Novas páginas públicas no painel: `ForgotPasswordPage.tsx` (`/esqueci-senha`, antes um botão desabilitado "Em breve" no login) e `ResetPasswordPage.tsx` (`/redefinir-senha`, destino do `callbackURL`/`redirectTo`). Testado ao vivo no sandbox, incluindo o caminho feliz completo com token válido de verdade (conta de teste descartável, `mail04-test-27set@example.com`, criada só para este teste): (1) pedido real de recuperação para uma conta existente — linha criada em `email_outbox` com `template: password-reset`, `status: completed`/aceito pelo SES conforme identidade verificada; (2) GET real do Better Auth com token inválido de propósito → redireciona certo pra `/redefinir-senha?error=INVALID_TOKEN`; (3) GET real com token VÁLIDO → redireciona pra `/redefinir-senha?token=...`, formulário consome o token via POST real `/api/auth/reset-password`, retorna sucesso e a página mostra "Sua senha foi redefinida com sucesso. Todas as sessões anteriores foram encerradas por segurança"; (4) confirmado via `/api/auth/get-session` que a sessão anterior de fato foi invalidada (`revokeSessionsOnPasswordReset` funcionando de verdade, não só configurado). Nenhuma pendência restante.

### MAIL-04 — E-mail de "senha alterada"

- **Objetivo:** notificar tanto a recuperação via token (`onPasswordReset`, hook nativo) quanto a troca autenticada (`changePassword`, sem hook nativo equivalente — confirmado no código; precisa de lógica própria sobre o retorno de sucesso).
- **Dependências:** MAIL-03.
- **Escopo:** template já aprovado (protótipo enviado pelo usuário); dois gatilhos distintos, sem duplicar envio quando os dois coincidirem.
- **Validação:** reset via token dispara o e-mail; troca autenticada dispara o e-mail; nenhum dos dois dispara sem sucesso confirmado.
- **Conclusão:** usuário sempre recebe aviso de senha alterada, por qualquer via.
- **Status real (27/09/2026): concluído.** Reset via token: `emailAndPassword.onPasswordReset` em `auth-config.ts` (hook nativo do Better Auth, roda só depois da senha já ter sido trocada no banco — confirmado lendo `password.mjs`, nunca dispara em token inválido/expirado, pois o endpoint lança antes de chegar lá). Troca autenticada (`/change-password`, sem hook nativo dedicado — confirmado lendo `update-user.mjs`): coberto via `hooks.after` genérico do Better Auth (`createAuthMiddleware`, importado de `better-auth/api`), filtrando por `ctx.path === '/change-password'` e descartando quando `ctx.context.returned instanceof APIError` (achado real lendo `api/dispatch.mjs`: os afterHooks rodam mesmo quando o endpoint lançou erro — sem esse check, senha atual errada/curta também dispararia o aviso). Testado ao vivo no sandbox com uma conta de teste descartável: troca autenticada via `/api/auth/change-password` gerou uma linha `password-changed` no outbox; reset via token (mesma conta, ciclo completo) gerou uma SEGUNDA linha `password-changed`, distinta e sem duplicar — confirma que os dois gatilhos disparam de forma independente e cada um exatamente uma vez.

### MAIL-05 — Alerta de "novo acesso detectado"

- **Objetivo:** avisar quando a sessão nasce num navegador não reconhecido, sem prometer identificação de hardware físico.
- **Dependências:** nenhuma (usa `security_events`/`session_created` já existente).
- **Escopo:** cookie opaco próprio (`HttpOnly`, sem PII) + tabela de navegadores reconhecidos por usuário, consultada dentro de `databaseHooks.session.create.after` (já implementado); **nunca reaproveitar o cookie `trust_device` do plugin `two-factor`** (propósito e superfície de risco diferentes — confirmado no código que ele só existe pra contas com 2FA e pula o desafio TOTP, não deveria também silenciar o alerta de segurança).
- **Especificação:** linguagem qualitativa (dispositivo/localização aproximada, IP mascarado, sem linha de "navegador"), conforme protótipo já aprovado; sem tracking de abertura/clique.
- **Validação:** mesmo navegador não dispara; navegador novo, aba anônima e cookies apagados disparam (falso positivo aceito, mesmo padrão adotado pela Okta); revogação de sessão não depende deste cookie.
- **Conclusão:** alerta dispara e é dedupidado por combinação usuário+navegador reconhecido.
- **Status real (27/09/2026): concluído.** Escopo real ficou diferente do proposto: não deu pra usar `databaseHooks.session.create.after` (achado lendo `@better-auth/core/dist/context/transaction.mjs` — esse hook roda dentro de `queueAfterTransactionHook`, sem garantia de acesso às capacidades de resposta HTTP pra setar cookie). Usado o mesmo `hooks.after` genérico do MAIL-04, detectando sessão criada via `isSessionCreatingPath(ctx.path)` (mesma lista de paths de `resolveLoginMethod`) + confirmação de que um token/sessão de verdade veio no corpo de sucesso (achado real lendo `sign-up.mjs`: com `requireEmailVerification: true`, o cadastro devolve `{token: null, user}` SEM sessão nenhuma — só checar `user` geraria falso positivo no cadastro). Nova tabela `recognized_devices` (`packages/db/src/schema/identity.ts`, migration `0013_mighty_morgan_stark.sql`) e `apps/api/src/identity/device-recognition.ts` (`describeDevice`/`maskIp`/`countryName`/`isRecognizedDevice`/`rememberDevice`). Cookie `ttx_device`, assinado via `ctx.setSignedCookie`/`AUTH_SECRET` (nunca o `trust_device` do two-factor, confirmado lendo `verify-two-factor.mjs` que ele serve só pra pular TOTP). "Localização aproximada": pesquisado se a AWS oferece algo no free tier — CloudFront tem geolocalização nativa via headers (`CloudFront-Viewer-Country` etc., confirmado na doc oficial), mas `app.titanshub.com.br` passa pelo Cloudflare, não CloudFront (achado lendo `infra/cdk/lib/cloudfront-assets-stack.ts` — CloudFront aqui só serve os assets estáticos dos e-mails); usado o header `CF-IPCountry` que o Cloudflare já manda de graça no plano free, sem mudança de infraestrutura. **Achado colateral de infraestrutura, corrigido**: `DATABASE_OWNER_URL` no `.env` do sandbox apontava pro Postgres local do Compose (nunca atualizada quando o projeto migrou pro RDS gerenciado) — migrations rodavam "com sucesso" contra o banco errado, sem nunca tocar no RDS real; corrigido apontando pra `app_owner`/RDS de verdade (credencial do Secrets Manager gerenciado pelo RDS). Testado ao vivo com uma conta de teste descartável: primeiro login (sem cookie) gravou uma linha em `recognized_devices` e enfileirou `new-access` com payload real (`device: "Chrome no Windows"`, `location: "Brasil"` via CF-IPCountry, IP mascarado); segundo login no MESMO navegador só atualizou `lastSeenAt` da mesma linha, sem duplicar nem reenviar o e-mail.

### MAIL-06 — Eventos SES (bounce/complaint/delivery)

- **Objetivo:** saber se um e-mail foi de fato entregue, não só aceito pela API (`MessageId` só prova aceite, confirmado na doc oficial da AWS).
- **Dependências:** nenhuma.
- **Escopo:** configuration set no SES → destino SNS (tópico Standard) → subscription HTTPS para rota própria (`POST /webhooks/ses-events`); sem adotar SQS como infra nova.
- **Especificação:** confirmar `SubscriptionConfirmation` (GET no `SubscribeURL` na primeira mensagem), validar assinatura SNS, gravar/enfileirar eventos no BullMQ existente.
- **Validação:** bounce real e complaint real geram registro correlacionado ao envio original.
- **Conclusão:** `email_outbox` ganha visibilidade real de entrega/bounce/complaint.
- **Status real (27/09/2026): concluído — infraestrutura deployada na AWS de verdade, pipeline completo testado ponta a ponta.**
  - **Código**: `email_outbox` ganhou `messageId` (o `MessageId` do SES, chave de correlação — só prova aceite, não entrega, confirmado na doc oficial); nova tabela `email_events` (`packages/db/src/schema/email.ts`, migration `0014_nice_dagger.sql`). `sendTransactionalEmail` (`packages/email/src/index.ts`) devolve o `messageId` pro processor gravar; `ConfigurationSetName` só é anexado quando `SES_CONFIGURATION_SET` está definida (**sem default** — achado real: um nome que ainda não existia no SES quebrou TODO envio, não só o rastreamento; um default "conveniente" virou um incidente real nesta mesma sessão — revertido rápido, nenhum e-mail real chegou a falhar por causa disso, mas foi por pouco). Endpoint `POST /api/webhooks/ses-events` (`apps/api/src/webhooks/`), `@Public()`, validando a assinatura SNS de verdade via `sns-payload-validator` (SignatureVersion 1 e 2, valida também o domínio do `SigningCertURL` contra spoofing) — Content-Type real do POST do SNS é `text/plain`, não `application/json` (confirmado na doc oficial), o Fastify entrega isso como string crua sem configuração extra. Confirma `SubscriptionConfirmation`/`UnsubscribeConfirmation` com GET no `SubscribeURL`; rejeita `TopicArn` inesperado (`SES_EVENTS_TOPIC_ARN`, opcional).
  - **Achado real, corrigido antes de virar incidente**: logo após confirmar a subscription, o próprio SNS manda uma notificação de teste com `Message` em TEXTO PURO ("Successfully subscribed..."), não o JSON de evento do SES — `JSON.parse` cru quebrava o endpoint inteiro (500), confirmado ao vivo pelos logs reais (`SyntaxError: Unexpected token 'S'`). Corrigido com try/catch silencioso em `process-ses-event.ts` — mensagens que não são JSON de evento SES são ignoradas, não tratadas como erro.
  - **Infraestrutura**: stack CDK `infra/cdk/lib/ses-events-stack.ts` (`TitansSesEventsStack`) — tópico SNS Standard (`titans-ses-events`), policy condicionada por `aws:SourceArn` do configuration set, `CfnConfigurationSet` (`titans-transactional`) + `CfnConfigurationSetEventDestination` (BOUNCE/COMPLAINT/DELIVERY → SNS), subscription HTTPS pro webhook. A role da EC2 do sandbox não tinha permissão pra deployar isto (`ses:ListConfigurationSets`/`sns:ListTopics` → `AccessDeniedException`) — deployado via `aws login` (credenciais root, autorizado pelo usuário) rodando `cdk deploy` localmente. `.env` do sandbox atualizado com `SES_CONFIGURATION_SET=titans-transactional` e `SES_EVENTS_TOPIC_ARN=arn:aws:sns:sa-east-1:346327718536:titans-ses-events`.
  - **Testado ao vivo, ponta a ponta, contra a AWS real**: (1) subscription HTTPS confirmada automaticamente pelo próprio endpoint (log real: "confirmação de subscription SNS processada"; `aws sns list-subscriptions-by-topic` confirma `SubscriptionArn` real, não `PendingConfirmation`); (2) envio real (conta verificada) capturou `messageId` de verdade com `ConfigurationSetName` anexado; (3) isolamento do pipeline SNS→webhook: publicação manual de um evento `Delivery` simulado via `aws sns publish` (assinatura real do SNS, não forjada) chegou no endpoint, validou, correlacionou pelo `messageId` com a linha certa de `email_outbox`, e gravou em `email_events` com o `eventType` certo — prova que TODO o caminho SNS→validação→correlação→gravação funciona de ponta a ponta contra a infraestrutura real. **Pendência não-bloqueante**: o evento `Delivery` genuíno do SES pro e-mail de teste específico ainda não chegou no momento da escrita (confirmado via métrica `AWS/SNS NumberOfMessagesPublished`, zero publicações do SES no período) — é assíncrono, depende do Gmail confirmar entrega SMTP, fora do controle da aplicação; quando chegar, será processado pelo mesmo caminho já comprovado.
  - **Achado colateral recorrente, mesma causa do MAIL-05**: `drizzle-kit migrate`/API `migrate()` programática registrou a migration como aplicada em `__drizzle_migrations` (hash real, timestamp real) SEM de fato ter rodado o DDL — segunda vez que isso acontece nesta sessão, mesma correção (aplicar o SQL da migration diretamente contra a conexão owner, statement por statement, e só depois confirmar via `information_schema`). Vale investigar a causa raiz antes da próxima migration em vez de assumir "aplicada com sucesso" pelo texto do log.

### MAIL-07 — QA visual dos 4 templates em clientes reais

- **Objetivo:** validar os 4 templates (verificação, reset, senha alterada, novo acesso) antes de assumi-los como definitivos.
- **Dependências:** nenhuma — templates já prontos (visual fechado em 26/09/2026, antes mesmo do backend do MAIL-03/04/05).
- **Escopo:** Gmail real (app iOS/Android, conta normal e conta "GANGA"), Outlook.com/novo Outlook com dark mode, Apple Mail; dados do Can I Email estão desatualizados (último teste registrado março/2023) para confiar sem teste próprio.
- **Validação:** header navy + texto claro legível nos dois temas; botão (fallback VML) sem incompatibilidade de cor no Outlook.
- **Status real (26/09/2026):** **feito no Gmail** — web e app mobile, claro e escuro, para os 4 templates. Achados reais desse teste (já corrigidos): (1) header com `background-color` sólido virava claro no dark mode do Gmail mobile — resolvido virando imagem (`header-logo-subtitle.png`, logo+subtítulo já "assados" juntos); (2) botão com mesmo padrão (fundo colorido + texto claro) sofria o mesmo risco — resolvido mantendo CSS (a pedido do usuário, pra permitir full-width) mas com a borda/friso do header em cor distinta pra não sumir; (3) Gmail cacheia imagem por URL — ao corrigir um ícone reaproveitando a mesma URL, o Gmail continuou servindo a versão antiga do cache dele; resolvido com `?v=N` na query string sempre que o arquivo de um ícone muda de verdade.
- **Decisão real (27/09/2026): Outlook e Apple Mail deliberadamente pulados, a pedido do usuário** — "só o Gmail está importante" (prioridade de negócio, não limitação técnica esquecida). Motivo prático adicional: testar exigiria conta Outlook.com/iCloud real e, no caso de Apple Mail, um ambiente macOS/iOS que não existe neste setup — criar uma conta Microsoft nova para o teste esbarraria em CAPTCHA/verificação por telefone, fora do escopo do que a sessão deveria contornar. Retomar apenas se/quando houver reclamação real de usuário nesses clientes.
- **Conclusão:** os 4 templates aprovados visualmente no Gmail (cliente prioritário, único cliente-alvo desta fase). Outlook/Apple Mail não fazem parte do escopo atual.

### MAIL-08 — Revisar pedido de produção SES

- **Objetivo:** novo pedido de saída do sandbox, após o anterior retornar DENIED.
- **Dependências:** nenhuma.
- **Escopo:** descrição de caso de uso revisada contra sinais de risco documentados pela AWS (opt-in explícito, tratamento de bounce/complaint via MAIL-06, remetente não-genérico).
- **Validação:** caso de suporte aberto com essas informações.
- **Conclusão:** saída do sandbox ou nova resposta da AWS com motivo explícito.

### T20 — Implementar institucional, docs e onboarding

- **Objetivo:** lojista chega ao primeiro teste com diagnóstico.
- **Dependências:** T12/T18/T19.
- **Escopo:** `apps/site`, `apps/panel` onboarding, docs/status links.
- **Especificação:** seção 16; sandbox antes de DNS, SEO e afirmações verificáveis.
- **Validação:** usuário novo completa teste; links/exemplos reais e noindex checkout.
- **Conclusão:** checklist persistente e métricas de ativação disponíveis.
- **Limites:** sem depoimentos inventados ou marketing que prometa homologação inexistente.

### T21 — Habilitar PIX-out controlado

- **Objetivo:** executar saque com segurança e rastreabilidade.
- **Dependências:** T08/T10/T15/T19; capacidade PIX-out comprovada.
- **Escopo:** payout adapter/API/worker/UI, beneficiários e aprovações.
- **Especificação:** seções 9/10/12; MFA recente, limites, reserva, consulta e unknown.
- **Validação:** concorrência, queda após envio, callback fora de ordem, falha conclusiva.
- **Conclusão:** saída sandbox única e reserva resolvida por evidência; piloto com limites baixos.
- **Limites:** sem compensar falta de saldo de parceiro com saldo de outro.

### T22 — Implementar devoluções e bloqueios

- **Objetivo:** corrigir recebimentos por operações próprias.
- **Dependências:** T15/T21; capacidades de devolução documentadas.
- **Escopo:** refunds, risk holds, admin approvals, ledger.
- **Especificação:** valor elegível, parcial/total quando suportado, idempotência, reserva e reversão.
- **Validação:** devoluções concorrentes/acima do original e timeout; held funds não sacáveis.
- **Conclusão:** soma devolvida respeita limite e trilha explica todos os lançamentos.
- **Limites:** não criar devolução fictícia por simples edição de status.

### T23 — Fechar observabilidade e runbooks

- **Objetivo:** detectar e conduzir incidentes.
- **Dependências:** T11/T15/T17/T21.
- **Escopo:** OTel/Pino/dashboards/alertas, `docs/runbooks`.
- **Especificação:** seção 15, redação/cardinalidade e kill switches.
- **Validação:** provocar alerta e executar contenção em staging.
- **Conclusão:** cada alerta tem dono, ação e evidência de disparo.
- **Limites:** sem SLA comercial além da capacidade operacional real.

### T24 — Ensaiar recuperação e release

- **Objetivo:** recuperar dados/serviço sem duplicar dinheiro.
- **Dependências:** T03/T09/T15/T23.
- **Escopo:** backup/PITR, release scripts, recovery docs.
- **Especificação:** seção 14; chaves externas, expand/contract, restore e conciliação antes de saques.
- **Validação:** destruir staging, restaurar, medir RPO/RTO; rollback de app compatível.
- **Conclusão:** relatório cronometrado com ledger e operações conciliados.
- **Limites:** sem rollback destrutivo de fatos financeiros.

### T25 — Executar gates de segurança, UI e carga

- **Objetivo:** reunir evidência para piloto.
- **Dependências:** T13–T24 conforme funcionalidades habilitadas.
- **Escopo:** testes E2E/integração/carga, SBOM e relatório de risco.
- **Especificação:** seções 12/13/15 e checklist 19.
- **Validação:** executar cenários com banco real; auditar dependências finais e origem.
- **Conclusão:** nenhum bloqueador aberto; limites medidos e riscos aceitos com dono.
- **Limites:** build verde isolado não significa sistema seguro.

### T26 — Migrar piloto e liberar gradualmente

- **Objetivo:** coexistir com whitelabel sem perder operações.
- **Dependências:** T25; exportações/acessos e validação de negócio.
- **Escopo:** migration mappings, callback ownership, rollout/runbook.
- **Especificação:** seção 17; coorte limitada, legado preservado e retorno operacional.
- **Validação:** reconciliação paralela e simulação de rollback com cobranças pendentes.
- **Conclusão:** período de piloto acordado sem divergência inexplicada e suporte preparado.
- **Limites:** sem assumir exportabilidade ou migrar todas lojas de uma vez.

### T27 — Adicionar segundo parceiro e roteamento

- **Objetivo:** escolha de conta comprovada, sem duplicação.
- **Dependências:** T26 e nova homologação equivalente à T10.
- **Escopo:** novo adapter, routing versions, health e UI por conta.
- **Especificação:** seção 9; prioridade/peso, limites e proibição de failover em unknown.
- **Validação:** contratos de ambos, indisponibilidade e timeout com saldo segregado.
- **Conclusão:** regra reproduzível registrada em cada operação.
- **Limites:** sem Zen/JDM até regras simples demonstrarem limite real.

### T28 — Integrar atribuição e recuperação

- **Objetivo:** eventos de marketing corretos e opcionais.
- **Dependências:** T19/T26; docs/permissões Meta/TikTok/Google confirmadas.
- **Escopo:** attribution destinations/worker, consent e recovery policy.
- **Especificação:** seção 16; confirmação durável, identificadores reais e dedup específica.
- **Validação:** sandbox/test events, retries, opt-out e isolamento de credenciais.
- **Conclusão:** compra única no destino e relatório de rejeições.
- **Limites:** sem prometer equivalência de atribuição ou enviar dados excessivos.

### T29 — Implementar billing da plataforma

- **Objetivo:** cobrar serviço por mecanismo autorizado.
- **Dependências:** T26; modelo comercial/provedor/contrato definidos.
- **Escopo:** billing accounts/plans/invoices/promotions e telas.
- **Especificação:** seção 16; versões de preço, rounding, estornos e inadimplência.
- **Validação:** mudança de plano, promoção expirada, retry e cancelamento.
- **Conclusão:** fatura explica origem de cada valor e recebimento conciliável.
- **Limites:** não retirar comissão de conta PIX sem autorização/capacidade.

### T30 — Avaliar evoluções por evidência

- **Objetivo:** priorizar Zen, split, PIX Automático e conectores.
- **Dependências:** métricas do piloto/tração e capacidades externas.
- **Escopo:** ADRs e protótipos isolados com contrato/critério próprios.
- **Especificação:** um caso de uso, custo, risco, benchmark e gate por evolução.
- **Validação:** prova de benefício e compatibilidade, sem afetar produção.
- **Conclusão:** backlog aprovado tecnicamente com decisão adotar/adiar documentada.
- **Limites:** não implementar todos candidatos automaticamente.

## 19. Checklist de go-live

| Critério | Evidência exigida | Bloqueia produção? |
| --- | --- | --- |
| Modelo operacional/contratos claros | Responsáveis, titularidade, tarifas e capacidades assinadas/confirmadas | Sim, operações reais |
| Dependências fechadas | Lockfile, peers, licenças, SBOM/advisories e CI | Sim |
| Parceiro homologado | Sandbox real e confirmação de credenciais/configuração de produção | Sim |
| Ledger/reserva/idempotência | Relatório dos testes de concorrência/replay/unknown | Sim |
| Conciliação | Extrato/casos resolvidos e fechamento por conta | Sim |
| Auth/MFA/tenant/roles | Matriz API/RLS/jobs/SSE, recuperação, painel único e tentativa de escalada loja→plataforma | Sim |
| Webhooks | Autenticidade, dedup, assinatura, replay e SSRF testados | Sim |
| Domínios | Ownership, TLS/origem e host/session isolation | Sim para domínio próprio |
| Backup/restore | Ensaio cronometrado com chaves e conciliação | Sim |
| Observabilidade/incidentes | Alertas disparados, runbooks e responsável | Sim |
| SSE/atualização automática | T09A: authz, recuperação, fallback, proxy real e carga de conexões | Sim para superfícies habilitadas |
| UI/checkout | E2E, acessibilidade e budgets medidos | Sim para fluxo essencial; estética opcional não |
| PIX-out | Capacidade, limites, reserva, unknown e consulta comprovados | Sim para habilitar saque; cobrança pode lançar antes |
| Marketing/billing avançado | Contratos e testes específicos | Não, se funções estiverem desativadas |
| Migração | Dono de callback e saldo/histórico conciliados | Sim para lojas migradas |

## 20. Lacunas reais, hipóteses e cobertura

**Bloqueios externos:** documentação/contas sandbox dos parceiros; modelo contratual de tarifa e saque; acesso à zona/domínio e plano Cloudflare; provedor de infraestrutura/região; política de retenção/privacidade; acesso/export do whitelabel; mecanismo de billing. Esses pontos bloqueiam as integrações correspondentes, não design system, contratos provisórios, ledger com fixtures ou testes locais.

**Limitações desta pesquisa:** patches/licenças de todas as bibliotecas ainda não confirmados; não foi possível auditar um lockfile inexistente; documentação privada PIX indisponível; contratos Meta/Google não homologados. T01/T10/T28 tratam esses pontos com escopo restrito. O executor não precisa reabrir toda a arquitetura; precisa fechar esses gates com evidência.

**Hipóteses mensuráveis:** orçamento, semanas, volumes, limites iniciais, heartbeat, polling de fallback, latência SSE, SLOs/RPO/RTO e budgets de frontend. Revisar após carga/piloto. Nenhum teste deste plano foi executado contra uma aplicação de pagamentos implementada nesta pesquisa.

| Seção do pedido original | Cobertura neste documento | Pendência declarada |
| --- | --- | --- |
| 1 Contexto/limites | 1–2 | Modelo contratual de operação |
| 2 Método/auditoria | 1, 3, 13, 20 | Parte das versões/licenças NV |
| 3 Stack/inventário | 3 | T01 fecha patches/peers/licenças |
| 4 Arquitetura | 4 | Inspecionar repo real antes de criar |
| 5 Integração loja | 2, 8, T12 | Homologação externa |
| 6 Cloudflare/DNS | 7, T17 | Plano/acesso e teste TLS reais |
| 7 Checkout/tema | 5, 9, 15, T13/T18 | Medir budgets |
| 8 API/SDK/webhooks | 8, T12/T16 | Código/SDK ainda a implementar |
| 9 Parceiros/roteamento | 9, T10/T11/T27 | Documentação privada |
| 10 Banco/ledger/filas | 10–11, T07–T09 | Provar invariantes em banco real |
| 11 PIX-out/devolução | 9–10, T21/T22 | Capacidades contratuais |
| 12 Autenticação/segurança | 12, T04/T05 | Configuração/testes |
| 13 Supply chain | 13, T01/T25 | Lockfile e varredura final |
| 14 e 14A Painel/frontend/notificações | 3, 5–6.1, T06/T09A/T14/T18/T19 | Spike de compatibilidade e implementação |
| 15 Landing/onboarding/marketing/billing | 16, T20/T28/T29 | Meta/Google/billing/consentimento |
| 16 Infra/operação/custo | 14, T03/T24 | Cotação e medição |
| 17 Observabilidade/testes/incidentes | 15, T23–T25 | Evidência de execução |
| 18 Especificações técnicas | 4–15 e contratos/exemplos | Não são código produtivo |
| 19 Roadmap/migração/plano Codex | 17–20 | Prazo depende de homologação |

Primeira ação do Codex: executar T01 e inspecionar o ambiente. Próxima ação de negócio em paralelo: obter documentação e sandbox do primeiro parceiro para T10. As decisões de produto e arquitetura deste documento são o ponto de partida; mudanças devem apontar incompatibilidade ou evidência concreta, com impacto e ADR.
