-- T07 (seção 10.2 do plano): garantias que não cabem no DSL de tabelas do
-- Drizzle — triggers, não colunas/constraints simples.

-- 1) Imutabilidade: journals/journal_lines são append-only. O trigger roda
-- ANTES de qualquer UPDATE/DELETE pra QUALQUER role que passar pela DML
-- normal (inclusive a dona das tabelas) — mais forte que RLS, que só filtra
-- por tenant. Corrigir published journal = novo journal de estorno, nunca
-- editar/apagar o original.
CREATE OR REPLACE FUNCTION ledger_prevent_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'journals e journal_lines são append-only: % em % não é permitido (linha %)',
    TG_OP, TG_TABLE_NAME, COALESCE(OLD.id, NULL);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journals_immutable
  BEFORE UPDATE OR DELETE ON journals
  FOR EACH ROW EXECUTE FUNCTION ledger_prevent_mutation();

CREATE TRIGGER journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_prevent_mutation();

-- 2) Balanceamento: soma de débitos = soma de créditos do journal inteiro,
-- checado só no COMMIT (DEFERRABLE INITIALLY DEFERRED) — assim as N linhas
-- de um journal podem ser inseridas uma a uma na mesma transação sem
-- violar a constraint no meio do caminho. Um CHECK de uma linha só não
-- prova soma entre linhas (seção 10.2), por isso isto é trigger, não CHECK.
CREATE OR REPLACE FUNCTION ledger_check_journal_balanced() RETURNS trigger AS $$
DECLARE
  affected_journal_id uuid;
  line_count integer;
  debit_sum numeric;
  credit_sum numeric;
BEGIN
  affected_journal_id := NEW.journal_id;

  SELECT count(*),
         coalesce(sum(amount_cents) FILTER (WHERE direction = 'debit'), 0),
         coalesce(sum(amount_cents) FILTER (WHERE direction = 'credit'), 0)
    INTO line_count, debit_sum, credit_sum
    FROM journal_lines
    WHERE journal_id = affected_journal_id;

  IF line_count < 2 THEN
    RAISE EXCEPTION 'journal % precisa de pelo menos 2 linhas (tem %)', affected_journal_id, line_count;
  END IF;

  IF debit_sum <> credit_sum THEN
    RAISE EXCEPTION 'journal % desbalanceado: débitos % != créditos %',
      affected_journal_id, debit_sum, credit_sum;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_check_journal_balanced();

-- 3) Projeção de saldo: mantida só por este trigger, nunca por escrita
-- direta da aplicação (balance_projections só tem política de SELECT pra
-- app_runtime — ver ledger.ts). SECURITY DEFINER: a função roda com o
-- privilégio de quem a criou (a role dona, na migração), não do chamador —
-- sem isso, app_runtime não teria política de INSERT/UPDATE nesta tabela
-- pra a própria trigger conseguir escrever.
--
-- Convenção contábil (seção 10.2): débito aumenta ativo; crédito aumenta
-- passivo/receita. `delta` é positivo quando a linha aumenta o saldo da
-- conta pela convenção normal dela, negativo caso contrário.
CREATE OR REPLACE FUNCTION ledger_apply_line_to_projection() RETURNS trigger AS $$
DECLARE
  account_kind ledger_account_kind;
  delta bigint;
BEGIN
  SELECT kind INTO account_kind FROM ledger_accounts WHERE id = NEW.account_id;

  IF (account_kind = 'asset' AND NEW.direction = 'debit')
     OR (account_kind <> 'asset' AND NEW.direction = 'credit') THEN
    delta := NEW.amount_cents;
  ELSE
    delta := -NEW.amount_cents;
  END IF;

  INSERT INTO balance_projections (account_id, balance_cents, last_journal_id, updated_at)
  VALUES (NEW.account_id, delta, NEW.journal_id, now())
  ON CONFLICT (account_id) DO UPDATE
    SET balance_cents = balance_projections.balance_cents + excluded.balance_cents,
        last_journal_id = excluded.last_journal_id,
        updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public;

CREATE TRIGGER journal_lines_apply_projection
  AFTER INSERT ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_apply_line_to_projection();
