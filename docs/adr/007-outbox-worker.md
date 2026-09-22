# ADR 007 — Inbox/outbox e workers (T09)

Status: implementado e validado contra Postgres E Redis reais (Testcontainers, sem mocks). 5/5
testes novos em `apps/worker`, mais 23/23 (`packages/domain`), 7/7 (`packages/db`) e 17/17
(`apps/api`) sem regressão — o T08 ganhou um produtor real de outbox (`payout.reserved`/
`payout.cancelled`) nesta tarefa.

## Decisão

- **Banco é fonte durável; Redis é mecanismo de execução** (seção 10.4, citada quase literalmente
  no design): `outbox_events`/`inbox_events` (`packages/db/src/schema/events.ts`) guardam TODO o
  estado que importa — status, tentativas, próximo horário de tentativa, último erro. O BullMQ só
  empurra "acorda e tenta processar isto agora"; ele não decide retry nem é onde o "aconteceu ou
  não aconteceu" mora.
- **Relay poll, não enfileiramento síncrono pós-commit** (`apps/worker/src/events/outbox-relay.ts`):
  quem grava o evento (`enqueueOutboxEvent`, chamado de dentro da MESMA transação do fato de
  negócio — ver `payouts.service.ts`) nunca toca Redis. Um processo TOTALMENTE separado
  (`relayPendingOutboxEvents`) relê `outbox_events WHERE status='pending'` periodicamente e
  enfileira no BullMQ. Isso elimina por construção a janela "commitou mas não enfileirou" citada na
  tarefa: não existe nenhum código que tente enfileirar logo após o commit pra cair no meio — o
  relay descobre o evento relendo o Postgres, sempre, mesmo que o processo que gravou tenha caído
  um segundo depois do commit.
- **`jobId = outbox_event.id`** faz o `queue.add()` ser idempotente do lado do BullMQ: se o relay
  rodar de novo antes do processor tirar o evento de `pending`, não duplica o job.
- **Reivindicação atômica por UPDATE condicional** (`processOutboxEvent`,
  `apps/worker/src/events/outbox-processor.ts`): `UPDATE outbox_events SET status='processing'
  WHERE id=X AND status='pending' RETURNING *`. Se a linha não voltar (0 rows), é reentrega de um
  evento que outra execução já reivindicou ou já terminou — vira no-op, `deliver()` nem roda de
  novo. "Repetição é no-op auditável" (seção 10.4) é literalmente isso.
- **Retry/backoff/DLQ vivem no Postgres, não no BullMQ**: o handler do BullMQ NUNCA relança em
  falha de negócio — ele calcula o próximo `next_attempt_at` (exponencial com jitter) e volta o
  evento pra `pending`, ou marca `failed` (o "DLQ": não é uma fila física separada, é o próprio
  status, consultável com evidência — `last_error`) quando esgota as tentativas. Do ponto de vista
  do BullMQ, o job sempre "terminou" — quem decide se/quando tentar de novo é sempre o relay, no
  próximo poll, lendo `next_attempt_at`. Evita ter duas fontes de verdade de retry brigando.
- **Dedup de inbox por `(source, external_id)`** (`recordInboxEvent`,
  `packages/db/src/events/record-inbox-event.ts`): mesmo padrão `ON CONFLICT DO NOTHING` do
  `IdempotencyService` (T08) — quem perde a corrida de INSERT só lê a linha existente e devolve
  `duplicate: true`, nunca erro, nunca uma segunda linha.
- **T08 ganhou um produtor real**: `createReservation`/`cancelReservation` agora gravam
  `payout.reserved`/`payout.cancelled` na MESMA transação do journal de reserva/cancelamento — não
  é um outbox de brinquedo desconectado, é o mecanismo que os saques de verdade vão usar quando um
  consumidor de verdade existir.

## Por que não usar o retry nativo do BullMQ

BullMQ tem seu próprio `attempts`/`backoff` por job — mas usar os dois (BullMQ E Postgres)
decidindo retry ao mesmo tempo cria duas fontes de verdade que podem divergir (ex.: BullMQ decide
tentar de novo em 5s, Postgres registra `next_attempt_at` em 30s — qual vale?). A seção 10.4 já
avisa: "BullMQ não garante execução financeira exatamente uma vez; desenho busca um único efeito
financeiro apesar de entrega repetida" — ou seja, o desenho não pode DEPENDER das garantias do
BullMQ. Deixar o Postgres decidir sozinho e o BullMQ só "avisar que é hora de tentar" resolve isso
sem ambiguidade.

## Testes

`apps/worker/test/outbox.integration.test.ts` (Testcontainers Postgres + Redis reais,
simultâneos): evento gravado direto no banco (sem tocar fila nenhuma) é pego depois pelo relay e
entregue — prova da resiliência a "crash entre commit e enqueue" por construção, não por
tratamento de exceção; processar o mesmo evento duas vezes só entrega uma ("entrega repetida");
retry esgota tentativas e vira `failed` com o erro certo registrado (backoff/DLQ, `maxAttempts`
configurável pra não esperar segundos reais no teste); evento fica `pending` no Postgres sem
nenhuma fila disponível e é processado normalmente quando a fila "volta" ("perda de Redis"); dedup
de inbox por `(source, external_id)`. `apps/api/test/payouts.integration.test.ts` (T08) continua
17/17 depois de `payouts.service.ts` passar a gravar outbox — confirma que a integração não
quebrou nenhum invariante já provado.

## Limites

Sem entrega de verdade: `deliver()` em `apps/worker/src/main.ts` só registra em log — SSE (T09A),
e-mail (T19) e webhooks de parceiro real (T10+) entram como implementações concretas desse mesmo
ponto de extensão, sem mudar o motor de retry/DLQ. Sem conciliação (seção 10.4, segunda metade —
não é escopo de T09, que é só "inbox/outbox e workers"). Sem painel/consulta de eventos
`failed` (DLQ) — hoje só é uma query SQL direta. Sem graceful shutdown testado sob carga real
(o `SIGTERM`/`SIGINT` handler em `main.ts` fecha `Worker`/`Queue` educadamente, mas não foi
exercido em teste automatizado, só revisado).
