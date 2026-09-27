import { randomUUID } from 'node:crypto';
import { passkey } from '@better-auth/passkey';
import { enqueueEmail, schema } from '@fintech-titans/db';
import { hash, verify } from '@node-rs/argon2';
import { type BetterAuthOptions, betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getIP } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { db } from '../db.js';
import {
  countryName,
  describeDevice,
  isRecognizedDevice,
  maskIp,
  rememberDevice,
} from '../identity/device-recognition.js';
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

/**
 * MAIL-05 (docs/plan.md): mesma lista de paths de `resolveLoginMethod`
 * acima, só que aqui como teste booleano (aquela função tem um fallback que
 * devolve o próprio `path` pra rota desconhecida — não dá pra reusar como
 * "é uma rota de login?" sem falso positivo). Achado real (lendo o
 * código-fonte de cada endpoint, better-auth@1.7.5 e @better-auth/passkey):
 * os 4 caminhos que criam sessão de verdade devolvem `{user}` (ou
 * `{session, user}`, no caso do passkey) no corpo de sucesso — mesma forma,
 * usada abaixo pra extrair quem logou sem precisar reimplementar sessão.
 */
const SESSION_CREATING_PATHS = [
  '/sign-in/email',
  '/sign-up/email',
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
];
function isSessionCreatingPath(path: string | undefined): boolean {
  if (!path) return false;
  if (SESSION_CREATING_PATHS.includes(path)) return true;
  return path.includes('/passkey/verify-authentication');
}

/**
 * Cookie próprio de reconhecimento de navegador — nome e propósito
 * deliberadamente distintos do `trust_device` do plugin `two-factor`
 * (achado real, lendo `verify-two-factor.mjs`: aquele cookie só existe pra
 * pular o desafio TOTP numa conta com 2FA ativo, é escopado a esse plugin;
 * reaproveitar ele aqui faria uma conta SEM 2FA nunca ter esse cookie, e
 * silenciaria o alerta pra quem MARCOU "confiar neste dispositivo" só na
 * tela de TOTP, não na intenção de "não me avise de novo").
 */
const DEVICE_COOKIE_NAME = 'ttx_device';
const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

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
    // Gate real de verificação de e-mail: sem isto, `emailVerification` abaixo
    // só manda o e-mail, mas login funciona igual sem confirmar nada. Achado
    // real (lendo better-auth@1.7.5/dist/api/routes/sign-up.mjs): quando
    // `sendOnSignUp` não é setado explicitamente, ele já usa este valor como
    // default — deixamos os dois explícitos mesmo assim, mais claro de ler.
    requireEmailVerification: true,
    password: {
      hash: (password) => hash(password),
      verify: ({ hash: hashed, password }) => verify(hashed, password),
    },
    // MAIL-03 (docs/plan.md): recuperação de senha de verdade. Achado real
    // (lendo better-auth@1.7.5/dist/api/routes/password.mjs): o `url` que
    // chega aqui já é `${baseURL}/reset-password/:token?callbackURL=...` —
    // um GET nele (`requestPasswordResetCallback`) só confere token+
    // callbackURL (sem consumir nada) e redireciona pro nosso callbackURL
    // com `?token=...`; quem de fato consome o token é o POST
    // `/reset-password`, disparado pelo formulário de nova senha
    // (ResetPasswordPage.tsx, apps/panel) depois da escolha da senha nova.
    // Diferente do e-mail de verificação (MAIL-01), não precisa do truque de
    // fragmento aqui: esse GET não tem efeito colateral, então um scanner de
    // e-mail rodando nele não consome/invalida o token de ninguém.
    resetPasswordTokenExpiresIn: 60 * 30,
    // Perfil fintech (seção 12 do plano, proposta do MAIL-03): redefinir a
    // senha encerra TODAS as sessões existentes, não só a que originou o
    // pedido — cobre tanto o dono legítimo trocando a senha quanto alguém
    // que só tinha a senha antiga (vazada) e é derrubado por esta troca.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await enqueueEmail(db, {
        toEmail: user.email,
        template: 'password-reset',
        payload: { url, userName: user.name, expiresInLabel: '30 minutos' },
      });
    },
    // MAIL-04 (docs/plan.md): aviso de "senha alterada" pro fluxo de reset
    // via token (link do e-mail). Achado real (password.mjs): este hook
    // roda depois da senha já ter sido trocada de verdade no banco — nunca
    // dispara em token inválido/expirado (o endpoint lança antes de chegar
    // aqui). O outro gatilho (troca autenticada, `/change-password`) não
    // tem hook nativo equivalente — coberto abaixo via `hooks.after`. Os
    // dois nunca disparam na mesma requisição (fluxos mutuamente
    // exclusivos: um não tem sessão ainda, o outro exige uma ativa), então
    // não existe risco real de e-mail duplicado pra um único evento.
    onPasswordReset: async ({ user }) => {
      await enqueueEmail(db, {
        toEmail: user.email,
        template: 'password-changed',
        payload: { userName: user.name, recoverUrl: `${appOrigin}/esqueci-senha` },
      });
    },
  },
  // Verificação de conta por e-mail (link) após o cadastro. Não manda e-mail
  // direto daqui (SES pode estar lento/fora do ar) — só grava no outbox
  // próprio (packages/db/src/schema/email.ts); quem entrega de verdade é
  // apps/worker, com retry durável, processo totalmente separado do
  // cadastro em si.
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    // MAIL-01 (docs/plan.md): `url` aqui é o link REAL do Better Auth
    // (`/api/auth/verify-email?token=...`) — GET nele já verifica a conta e
    // cria sessão, sem exigir clique nenhum. Achado real (pesquisa MAIL de
    // 26/09/2026, incidente documentado do Supabase com o mesmo padrão):
    // scanners de e-mail corporativos (Safe Links e equivalentes) fazem
    // esse GET automaticamente antes da entrega, "verificando" a conta no
    // lugar do usuário. Por isso o e-mail nunca recebe esse link direto:
    // ele viaja embrulhado no FRAGMENTO (depois do `#`) de uma página
    // pública do painel (`VerifyEmailPage`) — fragmento nunca é enviado ao
    // servidor em request nenhuma, só o JS já carregado no navegador do
    // usuário consegue ler; só um clique real consome o token de verdade.
    sendVerificationEmail: async ({ user, url }) => {
      const wrappedUrl = `${appOrigin}/verificar-email#url=${encodeURIComponent(url)}`;
      await enqueueEmail(db, {
        toEmail: user.email,
        template: 'verification',
        payload: { url: wrappedUrl },
      });
    },
  },
  // Celular e código de indicação do formulário de cadastro (tela de
  // registro). `phone` fica com dígitos só (código do país + número
  // nacional, sem "+" nem máscara) — o seletor de país e a formatação são só
  // apresentação, feitos no painel (LoginPage.tsx); gravar o valor decorado
  // tornaria consultas futuras (busca por telefone, envio de SMS) reféns do
  // formato de exibição.
  user: {
    additionalFields: {
      phone: { type: 'string', required: true, input: true },
      referralCode: { type: 'string', required: false, input: true },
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
    // `!== 'test'` (não `=== 'production'`): sandbox/staging roda com
    // `NODE_ENV=development` (infra/compose.yml) e precisa da proteção
    // igual; só o Vitest (que seta `NODE_ENV=test` sozinho) fica de fora —
    // os testes de integração criam várias contas em sequência rápida, no
    // mesmo IP (127.0.0.1), e estourariam a janela de 3 tentativas/10s.
    enabled: process.env.NODE_ENV !== 'test',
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
  // MAIL-04/MAIL-05 (docs/plan.md): dois avisos de segurança que não têm
  // hook nativo dedicado no Better Auth — `hooks.after` é o ponto de
  // extensão genérico oficial (roda depois de QUALQUER endpoint, filtrado
  // por `ctx.path`), preferido aqui em vez de interceptar a nível Fastify
  // como `register-auth-routes.ts` já faz pro lockout de login.
  //
  // Achado real (lendo api/dispatch.mjs): `hooks.after` roda mesmo quando o
  // endpoint lançou erro (`APIError` vira o próprio `ctx.context.returned`
  // nesse caso) — por isso o `instanceof APIError` abaixo, senão senha
  // errada/curta também disparava o aviso de "senha alterada" sem ter
  // alterado nada.
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const returned = ctx.context.returned;
      if (!returned || returned instanceof APIError) return;

      // MAIL-04: troca de senha autenticada (`/change-password`,
      // SettingsPage.tsx) — achado real lendo update-user.mjs, sem hook
      // nativo (diferente de `onPasswordReset`, que cobre só o fluxo por
      // token, ver `emailAndPassword` acima).
      if (ctx.path === '/change-password') {
        const user = (returned as { user?: { email?: string; name?: string } }).user;
        if (!user?.email) return;
        await enqueueEmail(db, {
          toEmail: user.email,
          template: 'password-changed',
          payload: { userName: user.name, recoverUrl: `${appOrigin}/esqueci-senha` },
        });
        return;
      }

      // MAIL-05: novo acesso detectado. `isSessionCreatingPath` cobre os 4
      // caminhos reais de login (achado real, lendo cada endpoint: todos
      // devolvem `{user}` ou `{session, user}` no sucesso — mesma forma).
      if (!isSessionCreatingPath(ctx.path)) return;
      const body = returned as {
        user?: { id?: string; email?: string; name?: string };
        token?: string | null;
        session?: { token?: string };
      };
      const user = body.user;
      // Achado real (sign-up.mjs): com `requireEmailVerification: true`, o
      // cadastro devolve `{token: null, user}` SEM criar sessão nenhuma
      // (`shouldSkipAutoSignIn`) — só o `user` não basta pra saber se uma
      // sessão de verdade nasceu; exige o token (top-level nos 3 primeiros
      // paths, dentro de `session.token` no passkey) presente de verdade.
      const sessionToken = body.token ?? body.session?.token;
      if (!user?.id || !user.email || !sessionToken) return;

      const existingDeviceId = await ctx.getSignedCookie(DEVICE_COOKIE_NAME, ctx.context.secret);
      if (existingDeviceId && (await isRecognizedDevice(user.id, existingDeviceId))) {
        await rememberDevice(user.id, existingDeviceId);
        return;
      }

      // Dispositivo novo (sem cookie, ou cookie de outra conta/adulterado):
      // gera um id opaco, grava, e assina um cookie próprio — nunca reusa o
      // valor recebido sem confirmar que já é reconhecido PARA ESTE
      // usuário (evita que o cookie de uma conta "reconheça" outra).
      const deviceId = randomUUID();
      await rememberDevice(user.id, deviceId);
      await ctx.setSignedCookie(DEVICE_COOKIE_NAME, deviceId, ctx.context.secret, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        maxAge: DEVICE_COOKIE_MAX_AGE,
        path: '/',
      });

      const ip = ctx.headers ? getIP(ctx.headers, ctx.context.options) : null;
      await enqueueEmail(db, {
        toEmail: user.email,
        template: 'new-access',
        payload: {
          userName: user.name,
          occurredAtLabel: new Date().toLocaleString('pt-BR', {
            dateStyle: 'short',
            timeStyle: 'short',
            timeZone: 'America/Sao_Paulo',
          }),
          device: describeDevice(ctx.headers?.get('user-agent')),
          location: countryName(ctx.headers?.get('cf-ipcountry')),
          maskedIp: maskIp(ip),
          reviewUrl: `${appOrigin}/settings`,
        },
      });
    }),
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
