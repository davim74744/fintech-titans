import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Substitui `nestjs-zod`: sua dependência `@nest-zod/z@2.0.0` chama
 * `zod.setErrorMap(...)` no top-level do módulo — só de ser importada, já
 * sobrescreve o error map global do Zod para o processo inteiro. Como o
 * Better Auth também usa zod internamente (mesma instância do pacote), isso
 * quebrava toda validação dele com `TypeError: zod.defaultErrorMap is not a
 * function` (a função não existe mais no Zod v4). Reproduzido de verdade
 * contra Postgres real via Testcontainers, não é suposição — ver
 * docs/dependencies.md.
 */
@Injectable()
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }
    return result.data;
  }
}
