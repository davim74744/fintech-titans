# ADR 005 — Dinheiro e ledger (T07)

Status: implementado e validado contra Postgres real. 8/8 testes de propriedade em
`packages/money`, 19/19 em `packages/domain` (11 de identidade + 8 de ledger), 7/7 testes de
integração em `packages/db` provando os invariantes direto no banco.

## Decisão

- **Duas barreiras, igual identidade (T04) e tenant (T05)**: `packages/domain/src/ledger`
  valida a proposta de journal em TS antes de qualquer INSERT (`validateJournalProposal` —
  mínimo de 2 linhas, valores positivos, débito somando igual a crédito); o banco confirma no
  COMMIT via trigger, e é o banco que decide de verdade — a validação em TS só evita uma viagem
  óbvia e desnecessária.
- **`packages/money` já tinha os primitivos** (bigint centavos, `allocate` por maior resto,
  parse/format) de um scaffold do T01; T07 só adicionou os testes de propriedade que faltavam.
- **Sem plano de contas de produção**: `ledger_accounts` modela só o mínimo que o motor exige
  (`kind`: asset/liability/revenue — seção 10.2, "débito aumenta ativo; crédito aumenta
  passivo"). Nenhuma tabela/coluna de conta de parceiro, tarifa ou custódia — o modelo contratual
  real ainda não fechou (T07, "Dependências"). A fixture usada nos testes (a receber do
  parceiro/obrigação disponível/receita de tarifa) é a tabela ilustrativa da seção 10.2, citada
  no próprio plano como "só se o contrato realmente adotar esse modelo" — não é a modelagem
  final.
- **Duas garantias vivem em SQL puro** (`packages/db/src/migrations/0003_ledger_invariants.sql`,
  gerada com `drizzle-kit generate --custom` — o DSL de tabelas do Drizzle não modela triggers):
  1. **Append-only**: trigger `BEFORE UPDATE OR DELETE` em `journals`/`journal_lines` que sempre
     rejeita com `RAISE EXCEPTION`, para QUALQUER role — inclusive a dona das tabelas. Mais forte
     que RLS (que só filtra por tenant): aqui nem um bug de autorização nem acesso direto ao
     banco conseguem editar/apagar um journal publicado. Corrigir é sempre outro journal de
     estorno.
  2. **Balanceamento**: `CREATE CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` em
     `journal_lines`, que soma débitos/créditos do journal inteiro e só falha no COMMIT — permite
     inserir as N linhas de um journal uma a uma na mesma transação sem violar a checagem no meio
     do caminho. Um `CHECK` de uma linha só nunca provaria soma entre linhas (seção 10.2).
- **Idempotência do fato de origem**: `journals.source_event_id` é `UNIQUE` — dois journals pro
  mesmo fato (ex.: `payment:pay_1:received` processado duas vezes por um webhook repetido) colidem
  na constraint, não duplicam o lançamento.
- **Saldo é projeção, não fonte de verdade**: `balance_projections` é mantida só por um trigger
  `AFTER INSERT` em `journal_lines` (`ledger_apply_line_to_projection`), nunca por escrita direta
  da aplicação — `app_runtime` só tem política de `SELECT` nessa tabela. A trigger roda
  `SECURITY DEFINER` (dona da própria função, não do chamador) justamente para conseguir escrever
  apesar disso. `packages/db/src/ledger/recompute-balances.ts` soma `journal_lines` do zero, em
  TS, usando a mesma convenção de sinal (`accountBalanceDelta`, espelhada da trigger em SQL) — o
  teste de integração prova que o replay reproduz exatamente `balance_projections` (seção 10.2:
  "saldo exibido é projeção reconstruível do ledger").
- **RLS nas quatro tabelas novas**, mesmo padrão do T05: `ledger_accounts`/`journals` por
  `organization_id` direto; `journal_lines` por subquery a `journals` (não denormaliza
  `organization_id`); `balance_projections` só leitura, por subquery a `ledger_accounts`. Helpers
  de sessão (`current_setting('app.user_id'...)` etc.) foram extraídos de `identity.ts` para
  `packages/db/src/schema/rls.ts` nesta tarefa — evita duplicar o `sql` template entre schemas.

## Por que trigger e não `CHECK`/stored procedure chamada pela aplicação

Um `CHECK` de linha (ex.: `amount_cents > 0`) não prova nada sobre a SOMA de várias linhas do
mesmo journal — por isso é `CONSTRAINT TRIGGER`, avaliado sobre o agregado. E não é a aplicação
que soma e decide "pode publicar": se fosse, um bug ou um acesso direto ao banco (migração
manual, humano com acesso de emergência) publicaria um journal desbalanceado sem que nada
impedisse. A trigger fecha essa lacuna igual RLS fechou a de tenant em T05.

## Testes

`packages/money/src/properties.test.ts` (fast-check): soma de `allocate` sempre fecha no total;
nenhuma parte negativa; cada parte a no máximo 1 centavo do ideal proporcional.
`packages/domain/src/ledger/properties.test.ts`: journals balanceados sempre válidos, journals
desbalanceados sempre rejeitados (incluindo geração de N linhas de débito/M de crédito com a
mesma soma total), menos de 2 linhas sempre rejeitado, `accountBalanceDelta` fechando a zero para
débito+crédito na mesma conta. `packages/db/test/ledger.integration.test.ts` (Testcontainers,
Postgres real): postar um recebimento de 3 linhas e conferir a projeção; `source_event_id`
duplicado rejeitado; replay via `recomputeBalances` batendo com `balance_projections`; INSERT
direto (fora de `postJournal`) com débito≠crédito rejeitado só no COMMIT; journal de 1 linha só
rejeitado; UPDATE e DELETE diretos rejeitados mesmo pela role dona das tabelas.

## Limites

Sem endpoints de API pra postar journal — T07 é só o motor (`packages/money`,
`packages/domain/ledger`, migrations), não `apps/api`; isso entra quando um recurso financeiro
real precisar publicar (pagamento, saque). Sem reserva/idempotência de payout (T08). Sem
inbox/outbox/reconciliação (T09/seção 10.4). `ledger_accounts` não tem vínculo com conta de
parceiro (`provider_accounts` não existe ainda — T10). Fixture de teste usa o modelo ilustrativo
da seção 10.2; produção não presume tarifa/custódia até o contrato fechar.
