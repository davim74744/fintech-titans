import { createHmac } from 'node:crypto';

/**
 * TOTP (RFC 6238) mínimo só para o harness de teste calcular o mesmo código
 * que um autenticador real geraria a partir do secret que o Better Auth
 * devolve em /two-factor/enable — não é uma implementação de produção, é
 * só para o teste conseguir "ser" o segundo fator sem depender de um app
 * externo. Produção usa a implementação do plugin two-factor do Better Auth.
 */
function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.replace(/=+$/, '').toUpperCase();
  let bits = '';
  for (const char of clean) {
    const value = alphabet.indexOf(char);
    if (value === -1) continue;
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function totpFromSecret(secretBase32: string, timeStepSeconds = 30, digits = 6): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / timeStepSeconds);

  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const hmac = createHmac('sha1', key).update(counterBuffer).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function secretFromTotpUri(totpUri: string): string {
  const url = new URL(totpUri);
  const secret = url.searchParams.get('secret');
  if (!secret) throw new Error(`no secret in TOTP URI: ${totpUri}`);
  return secret;
}
