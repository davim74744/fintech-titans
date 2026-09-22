import { createHash } from 'node:crypto';
import { type Database, schema } from '@fintech-titans/db';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

export class IdempotencyKeyReusedError extends Error {
  constructor(key: string) {
    super(`idempotency key "${key}" já foi usada com um payload diferente`);
    this.name = 'IdempotencyKeyReusedError';
  }
}

/** SQLSTATE 23505 = unique_violation — corrida real entre duas requisições com a mesma chave. */
export function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause;
  return cause?.code === '23505';
}

/**
 * Idempotência genérica por chave (T08, seção 10.3 passo 1 e seção 8.1:
 * "chave repetida devolve resultado salvo"). `tx` precisa já estar dentro
 * da MESMA transação da operação protegida — a linha em `idempotency_keys`
 * só é gravada DEPOIS que `fn()` termina com sucesso, então se `fn()`
 * lançar, a transação inteira volta atrás e nada fica gravado (nem a
 * chave): o cliente tenta de novo livremente.
 *
 * Corrida real (duas requisições com a MESMA chave, verdadeiramente
 * simultâneas): ambas passam pela leitura (nenhuma vê a outra ainda), as
 * duas rodam `fn()`, mas só UMA consegue de fato inserir a chave — a
 * segunda esbarra na unique constraint (`idempotency_keys_scope_org_key_unique`)
 * e sua transação INTEIRA sofre rollback, desfazendo também o efeito de
 * `fn()` que ela tinha acabado de rodar. Só um efeito sobrevive.
 */
@Injectable()
export class IdempotencyService {
  async run<T extends Record<string, unknown>>(
    tx: Database,
    params: { organizationId: string; scope: string; key: string; payload: unknown },
    fn: () => Promise<T>,
  ): Promise<{ result: T; replayed: boolean }> {
    const requestHash = hashPayload(params.payload);

    const [existing] = await tx
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.scope, params.scope),
          eq(schema.idempotencyKeys.organizationId, params.organizationId),
          eq(schema.idempotencyKeys.key, params.key),
        ),
      );

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new IdempotencyKeyReusedError(params.key);
      }
      return { result: existing.resultBody as T, replayed: true };
    }

    const result = await fn();

    await tx.insert(schema.idempotencyKeys).values({
      organizationId: params.organizationId,
      scope: params.scope,
      key: params.key,
      requestHash,
      resultBody: result,
    });

    return { result, replayed: false };
  }
}

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
