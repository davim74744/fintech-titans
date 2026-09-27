import { schema, withRequestContext } from '@fintech-titans/db';
import { and, eq } from 'drizzle-orm';
import { db } from '../db.js';

/**
 * MAIL-05 (docs/plan.md): descreve o dispositivo em linguagem qualitativa
 * ("Chrome no Windows"), sem afirmar identificação de hardware físico —
 * parser próprio, deliberadamente pequeno (cobre os casos reais do público
 * do produto), pra não puxar uma dependência externa só pra isto.
 */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  const os = (() => {
    if (/iphone|ipad|ipod/i.test(ua)) return 'iOS';
    if (/android/i.test(ua)) return 'Android';
    if (/windows/i.test(ua)) return 'Windows';
    if (/mac os x|macintosh/i.test(ua)) return 'macOS';
    if (/linux/i.test(ua)) return 'Linux';
    return null;
  })();
  // Ordem importa: Edge/Opera/Samsung Internet também têm "Chrome/" no
  // user-agent (baseados em Chromium); Chrome no iOS usa "CriOS/", não
  // "Chrome/", mas ainda tem "Safari/" — por isso CriOS vem antes de Safari.
  const browser = (() => {
    if (/edg\//i.test(ua)) return 'Edge';
    if (/opr\/|opera/i.test(ua)) return 'Opera';
    if (/samsungbrowser/i.test(ua)) return 'Samsung Internet';
    if (/firefox\//i.test(ua)) return 'Firefox';
    if (/crios\//i.test(ua)) return 'Chrome';
    if (/chrome\//i.test(ua)) return 'Chrome';
    if (/safari\//i.test(ua)) return 'Safari';
    return null;
  })();
  if (browser && os) return `${browser} no ${os}`;
  if (browser) return browser;
  if (os) return `Dispositivo ${os}`;
  return 'Dispositivo não identificado';
}

/** Mascara os dois últimos octetos (IPv4) ou grupos finais (IPv6) — o
 * suficiente pra dar contexto sem expor o endereço completo no e-mail. */
export function maskIp(ip: string | null | undefined): string {
  if (!ip) return 'Não disponível';
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    if (parts.length < 2) return '••••';
    return `${parts.slice(0, 2).join(':')}:••••`;
  }
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.•••.•••`;
  return '•••••';
}

/**
 * Nomes em português dos países mais prováveis pro público do produto —
 * mesmo subconjunto de `apps/panel/src/lib/countries.ts` (mercado
 * brasileiro + vizinhos + principais), duplicado aqui de propósito: é só
 * dado estático, não vale puxar uma dependência entre apps/panel e apps/api
 * só por isso. Código fora do mapa cai no fallback (o próprio ISO2).
 */
const COUNTRY_NAMES: Record<string, string> = {
  BR: 'Brasil',
  US: 'Estados Unidos',
  CA: 'Canadá',
  PT: 'Portugal',
  AR: 'Argentina',
  UY: 'Uruguai',
  PY: 'Paraguai',
  CL: 'Chile',
  BO: 'Bolívia',
  PE: 'Peru',
  CO: 'Colômbia',
  VE: 'Venezuela',
  EC: 'Equador',
  MX: 'México',
  GB: 'Reino Unido',
  IE: 'Irlanda',
  ES: 'Espanha',
  FR: 'França',
  DE: 'Alemanha',
  IT: 'Itália',
};

/**
 * "Localização aproximada" a partir do header `CF-IPCountry`, que o
 * Cloudflare já anexa de graça (plano free) em toda requisição proxiada —
 * sem precisar de CloudFront/serviço de geolocalização à parte (achado real
 * da pesquisa MAIL-05: `app.titanshub.com.br` passa pelo Cloudflare, não
 * pelo CloudFront, então os headers de geolocalização do CloudFront não se
 * aplicam aqui). Só país (cidade exigiria plano pago do Cloudflare).
 */
export function countryName(cfIpCountry: string | null | undefined): string {
  if (!cfIpCountry || cfIpCountry === 'XX' || cfIpCountry === 'T1') {
    return 'Localização não disponível';
  }
  return COUNTRY_NAMES[cfIpCountry.toUpperCase()] ?? cfIpCountry.toUpperCase();
}

/** `true` quando este dispositivo já é conhecido para este usuário. */
export async function isRecognizedDevice(userId: string, deviceId: string): Promise<boolean> {
  const rows = await withRequestContext(db, { userId, platformStaff: false }, (tx) =>
    tx
      .select({ id: schema.recognizedDevices.id })
      .from(schema.recognizedDevices)
      .where(
        and(
          eq(schema.recognizedDevices.userId, userId),
          eq(schema.recognizedDevices.deviceId, deviceId),
        ),
      ),
  );
  return rows.length > 0;
}

/** Grava (ou atualiza `lastSeenAt` de) o dispositivo reconhecido. */
export async function rememberDevice(userId: string, deviceId: string): Promise<void> {
  await withRequestContext(db, { userId, platformStaff: false }, (tx) =>
    tx
      .insert(schema.recognizedDevices)
      .values({ userId, deviceId })
      .onConflictDoUpdate({
        target: [schema.recognizedDevices.userId, schema.recognizedDevices.deviceId],
        set: { lastSeenAt: new Date() },
      }),
  );
}
