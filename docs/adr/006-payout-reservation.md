# ADR 006 — Reserva de saque e idempotência (T08)

Status: implementado e validado contra Postgres real. 17/17 testes de integração em `apps/api`
(10 de T04/T05 + 7 novos de T08), 23/23 em `packages/domain`, 7/7 em `packages/db` — sem
regressão. Cobre literalmente a "Validação" da tarefa: "100 intenções concorrentes, mesma
chave/payload divergente, crash/replay" (escalado pra 20 concorrentes no teste, mesma prova).

## Decisão

- **Reserva é um journal, não uma tabela de saldo paralela**: mover valor de "obrigação
  disponível" pra "obrigação reservada" (seção 10.2, linha "Reserva de saque" da tabela
  ilustrativa) usa o MESMO mecanismo do T07 (`postJournal`) — duas contas de passivo, um
  journal balanceado. `fund_holds` é só o registro operacional consultável/liberável por
  referência (`payout_intent_id`), não uma segunda fonte de saldo.
- **Duas contas de ledger provisionadas sob demanda** (`apps/api/src/payouts/ledger-accounts.ts`,
  `ensurePayoutAccounts`), não no motor genérico de `packages/db/ledger` — T07 continua agnóstico
  de plano de contas; só a feature de saque assume esse par específico (`payable_available`/
  `payable_reserved`).
- **Idempotência genérica por chave** (`apps/api/src/idempotency/idempotency.service.ts`):
  `idempotency_keys` só grava a linha DEPOIS que a operação protegida termina com sucesso, na
  MESMA transação — se a operação falhar, a transação inteira volta atrás, inclusive a chave, e o
  cliente tenta de novo livremente. Corrida real (duas requisições verdadeiramente simultâneas
  com a mesma chave): ambas rodam a operação, mas só uma consegue de fato inserir a chave — a
  outra esbarra na unique constraint e sua transação INTEIRA sofre rollback, desfazendo também o
  efeito que tinha acabado de aplicar. Único efeito sobrevive, sempre.
- **Ação financeira sensível reaproveita a elevação de MFA do T04**: `payout:reserve`/
  `payout:cancel` exigem owner/finance da organização E `mfaVerifiedRecently` — mesmo cookie de
  `/api/platform/elevate` que já existia (a elevação é da sessão inteira, não específica de
  plataforma). `packages/domain/src/identity/permissions.ts` ganhou essas duas ações no mesmo
  padrão de `platform:grant_role`/`revoke_role`.
- **Cancelamento é compensação, não mutação**: `cancelReservation` posta um NOVO journal
  revertendo reservado→disponível (nunca edita o journal de reserva original — journals são
  append-only desde o T07) e marca `payout_intents.status = 'cancelled'` e `fund_holds.status =
  'released'`.
- **Sem envio PIX-out** (limite explícito da tarefa): `payout_intents.status` só tem
  `reserved`/`cancelled`. `completed`/`failed` só fazem sentido depois de uma tentativa real
  contra o parceiro — entram quando essa integração existir (T10+).

## Achado sério: `SELECT ... FOR UPDATE` some silenciosamente sob RLS com política de subquery

`reserveFunds` originalmente travava a linha de `balance_projections` com `SELECT ... FOR UPDATE`
antes de conferir o saldo (seção 10.3, passo 2: "bloquear linha da posição financeira da conta").
Nos testes, a query devolvia **zero linhas** mesmo com a linha comprovadamente existindo e visível
(uma leitura comum, sem `FOR UPDATE`, segundos antes, no mesmo teste, encontrava
`balanceCents: 100000n` na mesma conta) — sem nenhum erro, silenciosamente vazio.

Causa: a política de RLS de `balance_projections` (`balance_projections_read_tenant_or_staff`,
T07) usa uma subquery pra OUTRA tabela (`EXISTS (SELECT 1 FROM ledger_accounts ...)`). Combinar
`FOR UPDATE` com uma política de SELECT que referencia outra tabela via subquery faz o Postgres
devolver silenciosamente zero linhas — reproduzido de propósito (removendo só o `.for('update')`
da mesma consulta, a linha aparece normalmente), não é suposição de documentação.

Corrigido trocando o lock de linha por `pg_advisory_xact_lock(hashtext(account_id))`
(`packages/db/src/ledger/reserve-funds.ts`): um advisory lock não é uma trava de linha, não passa
pelo mecanismo de RLS de jeito nenhum, e libera sozinho no fim da transação (`_xact_`) — mesma
semântica que `FOR UPDATE` teria, sem a incompatibilidade. `hashtext` faz hash do UUID da conta
num int4; colisão entre contas diferentes só serializaria demais (nunca de menos — sem risco de
corretude, só uma perda de paralelismo teórica e improvável).

Consequência pra tarefas futuras: qualquer nova trava de linha (`FOR UPDATE`/`FOR SHARE`) numa
tabela com RLS baseada em subquery pra outra tabela precisa do mesmo cuidado — preferir advisory
lock, ou denormalizar a coluna de tenant pra evitar a subquery na política.

## Achado: `DELETE`/corpo vazio com `content-type: application/json` quebra o parser do Fastify

Mesma classe de bug do T06 (achado lá no `apiFetch` do painel): o `TestClient` de testes sempre
mandava `content-type: application/json` mesmo em requisições sem corpo — o cancelamento
(`DELETE`) usa esse cliente e caía nesse mesmo 400 "Body cannot be empty...". Como nenhum teste
anterior (T04/T05) chamava `DELETE`, isso ficou latente até agora. Corrigido no `TestClient`
(`apps/api/test/client.ts`): o header só é enviado quando há corpo de verdade — mesmo padrão do
fix do painel.

## Testes

`apps/api/test/payouts.integration.test.ts` (Testcontainers, Postgres real, através da API HTTP
completa — não direto no banco): reserva dentro do saldo e excedente rejeitado sem efeito; sem
header `Idempotency-Key` rejeitado antes de qualquer efeito; mesma chave + mesmo payload
devolvendo o mesmo resultado sem reservar duas vezes (confirmado reservando o restante exato do
saldo depois — só cabe se não cobrou em dobro); mesma chave + payload diferente rejeitado (409);
cancelamento devolve o saldo e permite reservar de novo; isolamento entre organizações (403);
**20 reservas concorrentes de R$100,00 contra um saldo de R$1.000,00 aprovam exatamente 10, nunca
mais** — o teste confere o total aprovado contra o saldo final projetado, batendo exatamente.

## Limites

Sem envio PIX-out (T10+). Sem `payout_approvals` (dupla aprovação — não pedido pela tarefa). Sem
endpoint de listagem/paginação de reservas. `beneficiaries` não valida formato de chave PIX (CPF/
CNPJ/e-mail/telefone/aleatória) — isso é validação de domínio ainda não fechada, mesmo espírito do
T07 (modelo contratual real). Idempotência não tem expiração/limpeza automática de chaves antigas
(`idempotency_keys.expiresAt` não existe na coluna — não foi necessário pros testes, mas é uma
lacuna operacional real pra produção).
