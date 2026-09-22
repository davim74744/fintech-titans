# ADR 009 — Central de notificações (T19)

Status: implementado e validado contra Postgres/Redis reais (Testcontainers) e manualmente num
navegador real (payout reservado via API → worker materializa a notificação → painel mostra o sino
com contador, lista e marcação de lida, tudo ao vivo via SSE, sem refresh manual). 13/13 testes em
`packages/db` (6 novos de notificações), 28/28 em `apps/api` (4 novos), 5/5 em `apps/worker` — sem
regressão em nenhuma suíte pré-existente.

## Decisão

- **Quatro tabelas exatamente como a seção 6 do plano pede** (`notifications`, `notification_recipients`,
  `notification_preferences`, `notification_deliveries`) — mas `notification_deliveries` só recebe
  linhas do canal `in_app` por enquanto. Canal `email` fica com a tabela pronta (schema, enum,
  unique de dedup `(notification_id, recipient_id, channel, template_version)`) mas SEM nenhuma
  linha gravada até existir `RESEND_API_KEY` de verdade — gravar `status: 'pending'` pra um canal
  que nunca vai ser processado seria estado morto, não extensão.
- **O outbox de T09/T09A é o único mecanismo de origem, não um novo pipeline paralelo**:
  `createNotificationsForEvent` (packages/db/src/notifications/create-notifications-for-event.ts) é
  chamado de dentro do `deliver()` de `apps/worker` — o MESMO ponto que já publicava no Redis
  Pub/Sub desde T09A. Mapeamento `event_type` do outbox → categoria/papéis destinatários é regra
  pura em `packages/domain/src/notifications/index.ts` (`notificationRuleFor`), sem I/O — hoje só
  cobre `payout.reserved`/`payout.cancelled` (T08), os únicos produtores reais que existem;
  `sale`/`security`/`partner_outage`/`divergence`/`export_ready` da seção 6 entram quando os
  produtores respectivos existirem (T13+ pra vendas), não antes.
- **Idempotência por `notifications.event_id` único, não por chave separada**: reentrega do mesmo
  evento de outbox (retry do processor, T09) faz `INSERT ... ON CONFLICT (event_id) DO NOTHING` e
  para — sem duplicar destinatário nem entrega. Mesma filosofia de "repetição é no-op auditável" do
  inbox.
- **Notificação nova reusa o PRÓPRIO outbox pra avisar o SSE, sem inventar um segundo canal**:
  `createNotificationsForEvent` termina enfileirando um evento `notification.created` (mesmo
  `enqueueOutboxEvent` de sempre) — o relay pega esse evento no próximo ciclo e ele passa pelo MESMO
  `deliver()` de novo. Como `notification.created` não tem regra própria em
  `notificationRuleFor`, a segunda passada só publica no Pub/Sub (o que `deliver()` já faz
  incondicionalmente pra todo evento) — sem recursão, sem callback especial. Os tipos públicos
  `notification.created`/`notification.updated` já existiam no contrato SSE desde T09A
  (`packages/contracts/src/realtime.ts`) só esperando um produtor; este é o primeiro.
- **Leitura é sempre escopada por organização, como todo o resto da API** (`GET
  /api/organizations/:id/notifications`, não um endpoint global `/me/notifications`): o painel já
  assume uma organização ativa por vez em todo lugar (payouts, stores, SSE `context=store`) — seguir
  o mesmo modelo evita ter que resolver uma política de RLS com subquery pra achar "minhas
  notificações através de qualquer organização", que teria o mesmo risco de
  `SELECT ... FOR UPDATE` + subquery do T08 se algum dia precisasse de lock. RLS de `notifications`
  continua tenant-scoped simples (`organization_id = current_tenant_id`); `notification_recipients`
  é self-scoped (`recipient_id = current_user_id`) — quem realmente decide "isto é meu" é essa
  tabela, não a de organização.
- **Autorização da rota é `org:read` (a mesma de payouts), não uma ação nova**: qualquer membro que
  já pode ler dados operacionais da organização pode abrir a central — o que ele efetivamente VÊ é
  limitado pela junção com `notification_recipients` (um developer nunca é destinatário de
  `payout.reserved`, então a lista dele vem vazia mesmo tendo `org:read`). Testado explicitamente
  (owner/finance veem, developer não vê nada, outsider recebe 403).
- **Painel: sino no header do `AppShell`, não uma página dedicada** — `NotificationBell`
  (apps/panel/src/components/NotificationBell.tsx) usa TanStack Query direto (mesmo padrão de
  `AdminPage`, não Refine `useList`) porque o recurso não é uma listagem CRUD comum: precisa de
  `unread-count` e mutação de leitura com invalidação cruzada. Contagem por SSE
  (`subscribeToRealtimeEvents`, mesma granularidade grosseira de "qualquer evento invalida tudo" já
  documentada como limite do ADR 008) + polling de 30s como reserva, pausado quando a aba está
  oculta (`document.hidden`) — exatamente o que a seção 6 pede: "polling só como reserva durante
  indisponibilidade do stream".

## Testes

`packages/db/test/notifications.integration.test.ts` (6 testes, Postgres real): regra de
destinatário (owner/finance recebem, developer não), idempotência de reentrega do mesmo evento de
outbox, evento sem regra não cria nada, RLS isola quem não é destinatário, `unread_count`
decrementa e marcar-lida é idempotente, marcar a notificação de outra pessoa retorna `null` sem
efeito. `apps/api/test/notifications.integration.test.ts` (4 testes, Postgres+Redis reais, HTTP
fim a fim): mesma cobertura pela superfície HTTP real, incluindo 403 pra quem não é membro da
organização (BOLA) e 404 pra marcar uma notificação inexistente como lida.

Verificação manual complementar (sem mock nenhum): subi Postgres/Redis/API/worker/painel reais,
criei conta e organização pelo navegador, reservei um saque via API (rota ainda não tem UI —
T13+), confirmei no log do worker que `payout.reserved` gerou a notificação e um
`notification.created` foi publicado no Pub/Sub, voltei ao painel e vi o sino acender "1 não lida"
sem nenhum refresh manual, abri o popover, vi "Saque reservado" carregado via `GET
.../notifications`, cliquei pra marcar como lida e confirmei que o badge sumiu — prova de ponta a
ponta do caminho outbox → worker → Postgres → API → SSE → painel.

## Limites

Sem envio de e-mail real (Resend) — extensão point documentada acima, aguardando o usuário
provisionar `RESEND_API_KEY` e domínio de envio verificado (DKIM/SPF/DMARC), conforme a seção 6
exige antes de qualquer envio de produção. Sem `notification_preferences` sendo lida por nada ainda
(schema existe, ninguém escreve nem consulta) — só faz sentido quando o canal `email` existir de
verdade pra ter algo a preferir. Sem granularidade de invalidação por recurso no painel (mesmo
limite já documentado no ADR 008: qualquer evento SSE recarrega a lista inteira de notificações, não
só quando uma nova chega). Sem categorias além de `payout` com produtor real — `sale` (T13+),
`security`, `partner_outage`, `divergence`, `export_ready` esperam os respectivos eventos de
origem existirem.
