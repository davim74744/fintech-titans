import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocate } from './index.js';

/**
 * Testes de propriedade (T07, seção "Validação": "properties... de journal
 * desbalanceado"). `allocate` é a base do rateio usado por journals com
 * mais de uma linha do mesmo lado (ex.: tarifa dividida) — se o rateio não
 * fecha exatamente no total, nenhum journal construído em cima dele fecha.
 */
describe('allocate — propriedades', () => {
  it('a soma das partes sempre fecha exatamente no total, para qualquer peso não nulo', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.array(fc.bigInt({ min: 0n, max: 1000n }), { minLength: 1, maxLength: 20 }),
        (total, weights) => {
          fc.pre(weights.some((w) => w > 0n));
          const shares = allocate(total, weights);
          expect(shares.reduce((sum, s) => sum + s, 0n)).toBe(total);
        },
      ),
    );
  });

  it('nenhuma parte é negativa quando total e pesos são não negativos', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.array(fc.bigInt({ min: 0n, max: 1000n }), { minLength: 1, maxLength: 20 }),
        (total, weights) => {
          fc.pre(weights.some((w) => w > 0n));
          const shares = allocate(total, weights);
          expect(shares.every((s) => s >= 0n)).toBe(true);
        },
      ),
    );
  });

  it('cada parte fica a no máximo 1 centavo do ideal proporcional (correção do maior resto)', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.array(fc.bigInt({ min: 1n, max: 1000n }), { minLength: 1, maxLength: 20 }),
        (total, weights) => {
          const weightSum = weights.reduce((sum, w) => sum + w, 0n);
          const shares = allocate(total, weights);
          for (let i = 0; i < weights.length; i++) {
            const w = weights[i] ?? 0n;
            const s = shares[i] ?? 0n;
            const ideal = (total * w) / weightSum;
            const diff = s > ideal ? s - ideal : ideal - s;
            expect(diff <= 1n).toBe(true);
          }
        },
      ),
    );
  });
});
