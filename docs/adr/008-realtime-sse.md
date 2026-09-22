# ADR 008 — SSE e recuperação de atualizações (T09A)

Status: implementado e validado contra Postgres real, Redis real, DUAS instâncias de `apps/api`
reais (portas diferentes, mesmo Postgres/Redis) — a prova concreta de "duas réplicas" exigida pela
tarefa. 24/24 testes em `apps/api` (17 anteriores sem regressão + 7 novos de SSE), verificado
também manualmente no navegador (painel real, API real, worker publicando via Redis).

## Decisão

- **`@Sse()` do NestJS 11 + Fastify, sem reimplementar nada**: o achado do T04 sobre Fastify (corpo
  consumido antes da hora) não se repetiu aqui — o suporte a SSE do Nest 11.2.5 já lida com
  `AbortSignal`/desconexão do Fastify corretamente (`@SseSignal()`), confirmado por teste real, não
  suposição de changelog.
- **Contador global monotônico em vez de tabela de revisão separada**: `outbox_events.sequence`
  (`bigserial`, T09A) é ao mesmo tempo o `resource_version` do contrato SSE (seção 6.1) E a base da
  "revisão por organização" da reconciliação (`MAX(sequence) WHERE organization_id = X`) — uma
  fonte de verdade só, sem risco de dois contadores divergirem.
- **`sync.required` é sempre o primeiro evento, garantido por `concat`, não por timing**: a
  implementação inicial mandava o evento com `queueMicrotask` + `Subject.next()` — e ele se perdia
  silenciosamente, porque um `Subject` não guarda emissões pra quem assina DEPOIS, e o Nest só
  assina o `Observable` devolvido de forma assíncrona (depois que o handler retorna). Corrigido com
  `concat(of(syncRequiredEvent), subject.asObservable())`: `of(...)` emite e completa de forma
  síncrona assim que alguém assina, garantindo a ordem sem depender de quando exatamente o Nest
  decide assinar.
- **Reautorização + reconciliação + heartbeat no MESMO tick** (`RealtimeController.tick`, a cada
  `REALTIME_HEARTBEAT_INTERVAL_MS`, 15s em produção): reconstrói o `AuthContext` do zero (mesma
  função do T04, `IdentityService.getAuthContext` — nunca confia em nada guardado na conexão),
  fecha o stream se o acesso não existe mais, compara a sequência máxima do banco com a última
  encaminhada e manda `sync.required` se houver diferença, e só then manda o heartbeat. Simplifica
  três requisitos da seção 6.1 num laço só, sem timers concorrentes.
- **Registro em memória por instância + Redis Pub/Sub pro fan-out entre instâncias**
  (`RealtimeRegistryService`/`RealtimeSubscriberService`): cada processo de `apps/api` só conhece
  as próprias conexões SSE; o Pub/Sub é o único jeito de uma instância saber que outra tem uma
  conexão interessada. Ao (re)conectar no Redis (`ready`, que dispara também na primeira conexão),
  a instância manda `sync.required` pra TODAS as conexões locais — Pub/Sub é at-most-once (seção
  6.1), então uma desconexão momentânea pode ter perdido mensagens, e não há como saber quais.
- **`apps/worker` publica, não processa**: o `deliver()` de T09 (antes só logava) agora publica no
  Redis Pub/Sub via `publishRealtimeEvent` — mesmo ponto de extensão já documentado no ADR do T09,
  sem tocar no motor de retry/DLQ.
- **`packages/contracts` ganhou o primeiro uso real**: tipos do Pub/Sub (`RealtimePubSubMessage`) e
  do contrato SSE (`SseEventData`, `toPublicEventType`) — compartilhados entre `apps/worker`
  (publica), `apps/api` (assina/encaminha) e `apps/panel` (consome), nenhum dos três com acesso a
  banco, exatamente o propósito original do pacote.
- **`apps/panel` ganhou o `LiveProvider` do próprio Refine** (`apps/panel/src/lib/realtime.ts`), não
  um hook customizado desconectado — `useList`/`useOne` com `liveMode:'auto'` (ligado globalmente
  via `<Refine options={{liveMode:'auto'}}>`) reagem sozinhos a qualquer evento, sem
  `queryClient.invalidateQueries` manual espalhado pelas páginas. Uma conexão `EventSource` só
  (seção 6.1: "a conexão fica em um provider único"), fechada e reaberta quando o contexto
  (`/admin` vs. resto) ou a organização ativa mudam.

## Achado sério: `SELECT ... FOR UPDATE` sob RLS com política de subquery (revisitado do T08)

Não é um achado novo desta tarefa, mas a sequência de `outbox_events` (nova coluna) só funciona
porque a consulta que a lê (`MAX(sequence)`) é um `SELECT` simples, sem `FOR UPDATE` — o mesmo
bug do T08 (Postgres devolve zero linhas quando `FOR UPDATE` encontra uma política de RLS que
depende de subquery a outra tabela) se aplicaria aqui se a reconciliação algum dia precisasse travar
essa leitura. Documentado de novo aqui como lembrete: qualquer novo `FOR UPDATE` no realtime segue
essa mesma regra.

## Testes

`apps/api/test/realtime.integration.test.ts` — Postgres real, Redis real, DUAS instâncias reais de
`apps/api` (não mocks de rede): primeiro evento é sempre `sync.required`; `organizationId` ausente
no contexto `store` é 400; usuário fora da organização nem abre o stream (403, BOLA); evento
publicado no Redis chega em conexões nas DUAS instâncias ao mesmo tempo, isolado por organização
(outra organização nunca recebe); heartbeat chega periodicamente; evento gravado no banco SEM
publicar no Pub/Sub (simula perda de mensagem) é detectado no próximo heartbeat via comparação de
sequência; perder a membership da organização encerra o stream no heartbeat seguinte. Verificação
manual complementar no navegador: painel real → API real → worker publicando no Redis (via
`redis-cli PUBLISH`) → lista de lojas do painel refaz a consulta sozinha, sem nenhum refresh manual
— confirma o `LiveProvider` do Refine de ponta a ponta, o que os testes automatizados (que operam no
nível HTTP/SSE cru) não cobrem.

## Limites

Sem stream público de checkout (`GET /public/checkout/events`) — `apps/checkout` ainda não tem
sessão de checkout nenhuma implementada (T13+); construir o stream antes disso seria especulativo.
Sem sistema de notificações (`notification.created`/`updated` são tipos do contrato, mas não têm
produtor — entram quando a central de notificações existir). Painel hoje só tem UM produtor real de
eventos (`payout.*`, de T08) e nenhuma tela de pagamentos ainda — a lista de lojas do dashboard
reage a QUALQUER evento (inclusive de saque) só porque a granularidade de invalidação ainda é
"tudo", não por recurso; fica mais preciso quando houver mais de um tipo de produtor pra justificar
diferenciar. Sem teste de carga de conexões longas nem verificação contra Cloudflare/HTTP2 real
(seção 6.1 pede isso — seguem como gate de implantação, não como parte automatizada deste
repositório). Reconexão do subscriber Redis não foi forçada ao vivo num teste (o comportamento em
`ready` é o mesmo path testado na conexão inicial, então confiamos no mesmo código, mas não
provocamos uma queda real de Redis no meio de uma suíte).
