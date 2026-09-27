import { Body, Controller, HttpCode, Logger, Post } from '@nestjs/common';
import Validator from 'sns-payload-validator';
import { Public } from '../auth/public.decorator.js';
import { processSesEvent } from './process-ses-event.js';

const validator = new Validator();

/**
 * MAIL-06 (docs/plan.md): recebe as notificações que o SES publica no SNS
 * (configuration set → tópico → esta rota, protocolo HTTPS). Sem sessão
 * nenhuma — quem chama é o próprio SNS, não um usuário logado.
 *
 * Content-Type real do POST do SNS é `text/plain`, não `application/json`
 * (confirmado na doc oficial da AWS e na lib de validação) — o Fastify já
 * entrega isso como string crua por padrão, exatamente o que
 * `sns-payload-validator` espera.
 */
@Controller('webhooks')
@Public()
export class SesEventsController {
  private readonly logger = new Logger(SesEventsController.name);

  @Post('ses-events')
  @HttpCode(200)
  async handle(@Body() body: unknown) {
    let payload: Awaited<ReturnType<typeof validator.validate>>;
    try {
      payload = await validator.validate(body as string);
    } catch (error) {
      this.logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'assinatura SNS inválida, descartando',
      );
      return { status: 'ignored' };
    }

    // Recomendação oficial da AWS contra spoofing: rejeitar TopicArn
    // inesperado, mesmo com assinatura válida (uma assinatura válida de OUTRO
    // tópico legítimo do SNS não autoriza escrever eventos aqui).
    const expectedTopicArn = process.env.SES_EVENTS_TOPIC_ARN;
    if (expectedTopicArn && payload.TopicArn !== expectedTopicArn) {
      this.logger.warn({ topicArn: payload.TopicArn }, 'TopicArn inesperado, descartando');
      return { status: 'ignored' };
    }

    if (payload.Type === 'SubscriptionConfirmation' || payload.Type === 'UnsubscribeConfirmation') {
      if (payload.SubscribeURL) await fetch(payload.SubscribeURL);
      this.logger.log({ type: payload.Type }, 'confirmação de subscription SNS processada');
      return { status: 'confirmed' };
    }

    if (payload.Type === 'Notification') {
      await processSesEvent(payload.Message);
    }

    return { status: 'ok' };
  }
}
