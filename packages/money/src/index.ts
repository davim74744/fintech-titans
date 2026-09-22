/**
 * Valores em BRL são representados como bigint em centavos. Nunca usar float
 * para dinheiro. Esta é a semente para T07 (packages/domain/ledger); os
 * invariantes completos de arredondamento/rateio e os property tests
 * pertencem àquela tarefa, não a este scaffold.
 */

export type Cents = bigint;

export function add(a: Cents, b: Cents): Cents {
  return a + b;
}

export function subtract(a: Cents, b: Cents): Cents {
  return a - b;
}

/**
 * Rateio de `total` entre `weights` pelo método do maior resto, fechando
 * exatamente em `total` centavos. Os pesos são inteiros não negativos
 * (por exemplo, basis points).
 */
export function allocate(total: Cents, weights: readonly bigint[]): Cents[] {
  const weightSum = weights.reduce((sum, w) => sum + w, 0n);
  if (weightSum === 0n) {
    return weights.map(() => 0n);
  }

  const shares = weights.map((w) => (total * w) / weightSum);
  const allocated = shares.reduce((sum, s) => sum + s, 0n);
  let remainder = total - allocated;

  const remainders = weights
    .map((w, i) => ({ i, r: (total * w) % weightSum }))
    .sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : 0));

  const result = [...shares];
  for (const { i } of remainders) {
    if (remainder <= 0n) break;
    result[i] = (result[i] ?? 0n) + 1n;
    remainder -= 1n;
  }

  return result;
}

const DECIMAL_AMOUNT_PATTERN = /^(?<sign>-)?(?<whole>\d+)(?:\.(?<fraction>\d{1,2}))?$/;

export function parseReaisToCents(input: string): Cents {
  const normalized = input.trim().replace(',', '.');
  const match = DECIMAL_AMOUNT_PATTERN.exec(normalized);
  if (!match?.groups) {
    throw new Error(`Invalid decimal amount: ${input}`);
  }
  const { sign, whole, fraction = '' } = match.groups;
  if (whole === undefined) {
    throw new Error(`Invalid decimal amount: ${input}`);
  }
  const paddedFraction = fraction.padEnd(2, '0');
  return (sign ? -1n : 1n) * (BigInt(whole) * 100n + BigInt(paddedFraction));
}

export function formatCentsAsString(cents: Cents): string {
  return cents.toString();
}
