import { passkey } from '@better-auth/passkey';
import { schema } from '@fintech-titans/db';
import { hash, verify } from '@node-rs/argon2';
import { type BetterAuthOptions, betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { db } from '../db.js';
import { recordSecurityEvent } from '../identity/security-events.js';
import { redisSecondaryStorage } from './redis-secondary-storage.js';

/**
 * Config em módulo separado do bootstrap Nest (seção 12 do plano). `authOptions`
 * é exportado à parte de `auth` para que `scripts/print-auth-schema.ts` consiga
 * derivar o schema de tabelas exigido pelos plugins sem subir o app inteiro.
 *
 * Nota T01: NÃO usamos a CLI oficial (`@better-auth/cli`) para gerar o schema —
 * a versão estável mais recente (1.4.21) embute um `better-auth@1.4.21` interno,
 * desalinhado do core 1.7.5 que este app realmente usa. Em vez disso,
 * `scripts/print-auth-schema.ts` chama `getSchema()` de `better-auth/db` — API
 * pública do MESMO pacote/versão instalada — para obter a lista de
 * tabelas/campos com garantia de que reflete o runtime real.
 *
 * Senha: argon2id via @node-rs/argon2 (seção 3 do plano), não o scrypt
 * default do Better Auth. MFA: TOTP (two-factor plugin, seção 12) e passkey
 * (@better-auth/passkey) — nunca escrever cerimônia WebAuthn própria.
 */

const authSecret = process.env.AUTH_SECRET;
if (!authSecret) {
  throw new Error('AUTH_SECRET não definida');
}

export const appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173';
const rpID = new URL(appOrigin).hostname;

/**
 * Mesma técnica do plugin oficial `last-login-method` (resolver pelo
 * `ctx.path` do hook) — ver comentário em `databaseHooks.session.create`
 * abaixo. Para conta com 2FA ativo, `/sign-in/email` NÃO cria sessão de
 * verdade (só devolve `twoFactorRedirect`); a sessão real só nasce em
 * `/two-factor/verify-totp`/`verify-backup-code` — por isso o path que
 * chega aqui já reflete o fator que realmente autenticou, não o primeiro
 * passo.
 */
function resolveLoginMethod(path: string | undefined): string {
  if (!path) return 'unknown';
  if (path === '/sign-in/email' || path === '/sign-up/email') return 'password';
  if (path === '/two-factor/verify-totp') return 'totp';
  if (path === '/two-factor/verify-backup-code') return 'backup_code';
  if (path.includes('/passkey/verify-authentication')) return 'passkey';
  return path;
}

export const authOptions = {
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  secret: authSecret,
  baseURL: appOrigin,
  trustedOrigins: [appOrigin],
  // Achado real (auditoria de segurança do login, item 6/8): sem isto, a
  // sessão roda no default do Better Auth — `expiresIn: 7 dias`,
  // `updateAge: 24h` (lido em create-context.mjs) — ou seja, uma sessão
  // ativa (mesmo esporadicamente, uma vez por dia) nunca expira de verdade.
  // Plano (seção 12) pede "duração definida por risco"; um painel com acesso
  // a saque/dados financeiros não deveria manter sessão viva por padrão só
  // porque o navegador nunca fechou. Não é duração por papel/risco individual
  // (Better Auth não separa isso por sessão) — é um teto mais conservador
  // pra todo mundo: 12h de vida, renovada a cada 1h de uso ativo (sessão
  // ociosa expira no mesmo dia; sessão em uso contínuo não interrompe o
  // trabalho). Ações sensíveis continuam exigindo reautenticação recente à
  // parte (`mfa_elevated`, janela bem mais curta) — isso aqui é só a sessão
  // "estar logado", não substitui a elevação.
  session: {
    expiresIn: 60 * 60 * 12,
    updateAge: 60 * 60,
  },
  emailAndPassword: {
    enabled: true,
    password: {
      hash: (password) => hash(password),
      verify: ({ hash: hashed, password }) => verify(hashed, password),
    },
  },
  // Rate limit dedicado do login (item pendente da seção 5.3B/passkey-login.md).
  // Achado real lendo better-auth/dist/context/create-context.mjs: o Better
  // Auth já vem com rate limit embutido pra `/sign-in*`/`/sign-up*` (3
  // tentativas por 10s por IP) e o próprio plugin `twoFactor()` declara o
  // dele pra `/two-factor/*` (mesma janela) — nenhuma das duas regras
  // precisa ser escrita aqui. Só o interruptor geral (`enabled`) que por
  // padrão só liga sozinho quando `NODE_ENV === 'production'` — deixamos
  // explícito em vez de depender disso implicitamente, senão staging (ou
  // qualquer ambiente sem essa env exata) ficaria sem proteção sem avisar.
  //
  // Item 8/8 (retomado, auditoria de segurança do login): `storage: 'memory'`
  // (padrão) não é compartilhado entre réplicas — um ataque distribuído
  // contra várias instâncias reseta o contador em cada uma. `REDIS_URL` já é
  // infraestrutura obrigatória desta app (BullMQ, realtime — `main.ts`
  // recusa subir sem ela), então `secondaryStorage` (ponto de extensão
  // oficial do Better Auth, `redis-secondary-storage.ts`) reusa o que já
  // existe em vez de aceitar a limitação "aceitável pra v1" indefinidamente.
  secondaryStorage: redisSecondaryStorage,
  rateLimit: {
    enabled: true,
    storage: 'secondary-storage',
  },
  // Achado real (auditoria de segurança do login, item 7/8): nenhum login
  // era registrado em lugar nenhum — nem sucesso, nem "novo dispositivo".
  // `databaseHooks` só cobre os modelos "base" do Better Auth (user,
  // account, session, verification — não `twoFactor`/`passkey`, tabelas de
  // plugin que mudam via adapter cru, fora deste mecanismo), mas
  // `session.create` já cobre TODO login bem-sucedido de qualquer método
  // (senha, TOTP, backup code, passkey — todos terminam criando uma
  // sessão), com ip/user-agent que o próprio Better Auth já grava na linha.
  //
  // Método de login: `context.path` é o mesmo dado que o plugin oficial
  // `last-login-method` usa pra resolver isto (lido em
  // dist/plugins/last-login-method/index.mjs) — reaproveitamos a técnica
  // em vez de instalar o plugin inteiro (que guarda só o ÚLTIMO método num
  // cookie/campo do user, não um histórico por sessão como já temos aqui).
  databaseHooks: {
    session: {
      create: {
        after: async (session, context) => {
          await recordSecurityEvent(session.userId, 'session_created', {
            metadata: { method: resolveLoginMethod(context?.path) },
            ipAddress: session.ipAddress ?? undefined,
            userAgent: session.userAgent ?? undefined,
          });
        },
      },
    },
  },
  plugins: [
    // Achado real (auditoria de segurança do login, lendo o pacote instalado
    // better-auth@1.7.5, node_modules/.../dist/plugins/two-factor/backup-codes/index.mjs):
    // sem `storeBackupCodes`, os códigos de backup ficam gravados em
    // `two_factor.backup_codes` como JSON em texto puro — plano (seção 12)
    // exige hash. O plugin não oferece hash de verdade (a verificação
    // decodifica e compara texto puro contra o array inteiro, então uma
    // função irreversível quebraria a comparação) — só "texto puro" ou
    // criptografia reversível via `symmetricEncrypt`/AUTH_SECRET. É o mesmo
    // padrão já usado na correção de UV do passkey: usar o ponto de extensão
    // oficial do plugin em vez de escrever criptografia própria.
    twoFactor({ backupCodeOptions: { storeBackupCodes: 'encrypted' } }),
    passkey({
      rpID,
      rpName: 'Plataforma',
      // PK-LOGIN-02/03 (docs/passkey-login.md, seções 3 e 8): credencial
      // descobrível (sem pedir e-mail antes do login) e verificação local
      // obrigatória (PIN/biometria), não só "preferida".
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
      // Achado real (T01 desta feature, lendo o pacote instalado
      // @better-auth/passkey@1.7.5, node_modules/.../dist/index.mjs): a
      // chamada interna a verifyRegistrationResponse/verifyAuthenticationResponse
      // (@simplewebauthn/server) tem `requireUserVerification: false` FIXO
      // no código — não é configurável pelas opções acima, que só mudam o
      // que é PEDIDO ao navegador, não o que o servidor EXIGE de volta. O
      // `@simplewebauthn/server` sempre devolve `userVerified` no resultado
      // independente dessa flag; os hooks abaixo são o ponto de extensão
      // oficial do plugin (não uma cerimônia WebAuthn própria) pra fechar
      // essa lacuna sem tocar em criptografia.
      registration: {
        afterVerification: ({ verification }) => {
          if (!verification.registrationInfo?.userVerified) {
            throw new Error(
              'Verificação local (PIN/biometria) obrigatória para cadastrar uma passkey.',
            );
          }
        },
      },
      authentication: {
        afterVerification: ({ verification }) => {
          if (!verification.authenticationInfo.userVerified) {
            throw new Error(
              'Verificação local (PIN/biometria) obrigatória para entrar com passkey.',
            );
          }
        },
      },
    }),
  ],
} satisfies BetterAuthOptions;

export const auth = betterAuth(authOptions);
