import 'reflect-metadata';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { appOrigin } from './auth/auth-config.js';
import { registerAuthRoutes } from './auth/register-auth-routes.js';
import { registerUnhandledRejectionGuard } from './process-guards.js';

registerUnhandledRejectionGuard();

async function bootstrap() {
  const authSecret = process.env.AUTH_SECRET;
  if (!authSecret) throw new Error('AUTH_SECRET não definida');
  // RealtimeModule (T09A) exige isto pra assinar o Pub/Sub — falha aqui é
  // mais clara que deixar o NestFactory.create() abortar no meio do boot.
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL não definida');

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true }),
  );

  const fastify = app.getHttpAdapter().getInstance();
  // Achado real (auditoria de segurança do login, item 5/8): antes registrado
  // sem opções — CSP default do Helmet é genérica, pensada pra quem também
  // serve HTML por aqui. Esta API só devolve JSON (o HTML do painel é
  // servido pelo Caddy, ver infra/Caddyfile, que agora tem a CSP real da
  // página); então aqui só faz sentido travar tudo — nenhum motivo pra este
  // processo servir/executar script, estilo ou frame de qualquer origem.
  await fastify.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await fastify.register(cookie, { secret: authSecret });
  // Achado real (auditoria de segurança do login, item 4/8): `@fastify/cors`
  // já era dependência instalada (seção 3.1 do plano) mas nunca foi
  // registrado — a API inteira rodava sem política de CORS explícita, só as
  // rotas cruas do Better Auth (register-auth-routes.ts) tinham checagem de
  // origem própria via `trustedOrigins`. Mesmo allowlist do Better Auth
  // (`appOrigin`), pra cobrir também as rotas Nest normais
  // (/api/platform/*, /api/organizations/* etc.) com uma política única e
  // auditável, não implícita.
  await fastify.register(cors, { origin: [appOrigin], credentials: true });

  // Mesmo prefixo que Caddy encaminha em produção e o proxy do Vite em dev
  // (seção 4 do plano: "Caddy encaminha /api do painel para Nest") — sem
  // isto, toda rota fora de /api/auth/* (registrada direto no fastify,
  // abaixo) ficaria inalcançável a partir do navegador.
  app.setGlobalPrefix('api');

  // Rota crua do Better Auth, fora do pipeline de guards/pipes do Nest —
  // sessão/CSRF/origin-check são responsabilidade do próprio Better Auth aqui.
  registerAuthRoutes(fastify);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: '0.0.0.0' });
}

void bootstrap();
