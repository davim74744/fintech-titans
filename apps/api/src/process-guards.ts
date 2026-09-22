import { Logger } from '@nestjs/common';

let registered = false;

/**
 * Rede de segurança pra rejeição não tratada (achado da revisão geral
 * pós-T19): a conexão de assinatura do `RealtimeSubscriberService`
 * (realtime-subscriber.service.ts) mantém reconexão automática do ioredis —
 * quando o Redis cai e volta a cair repetidamente, o próprio ioredis rejeita
 * uma promise interna de resubscribe fora de qualquer `try/catch` nosso
 * (reproduzido em apps/api/test/health.integration.test.ts). Sem este
 * handler, o comportamento padrão do Node desde a v15 é encerrar o processo
 * inteiro por causa disso — o que derrubaria TODA a API (não só o SSE) por
 * uma instabilidade do Redis que o próprio design do realtime (ADR 008:
 * Pub/Sub é at-most-once, `sync.required` cobre mensagem perdida) já assume
 * como tolerável. Só loga; nunca decide reiniciar o processo aqui.
 *
 * Chamado tanto por `main.ts` (processo real) quanto pelos testes de
 * integração que sobem um `NestFactory` próprio sem passar por `main.ts` —
 * `registered` evita registrar o mesmo listener várias vezes quando vários
 * arquivos de teste chamam isto no mesmo processo do vitest.
 */
export function registerUnhandledRejectionGuard(): void {
  if (registered) return;
  registered = true;
  process.on('unhandledRejection', (reason) => {
    new Logger('UnhandledRejection').error(
      reason,
      'unhandled promise rejection — processo continua',
    );
  });
}
