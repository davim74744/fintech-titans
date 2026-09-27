import { schema } from '@fintech-titans/db';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';

const SES_EVENT_TYPE_MAP: Record<string, (typeof schema.emailEventTypeEnum.enumValues)[number]> = {
  Bounce: 'bounce',
  Complaint: 'complaint',
  Delivery: 'delivery',
};

/**
 * MAIL-06 (docs/plan.md): grava um evento real de entrega/bounce/complaint,
 * publicado pelo SES via SNS. `rawMessage` é a string JSON dentro de
 * `payload.Message` da notificação SNS (formato documentado em "Examples of
 * event data that Amazon SES publishes to Amazon SNS" — `mail.messageId` é
 * o mesmo `MessageId` que `sendTransactionalEmail` já grava em
 * `email_outbox` no momento do envio).
 *
 * Tipos fora do mapa (Send, Reject, Open, Click, Rendering Failure,
 * DeliveryDelay, Subscription) são ignorados sem erro — o configuration set
 * só está configurado pra emitir Bounce/Complaint/Delivery, mas um evento
 * inesperado não deveria derrubar o webhook inteiro.
 *
 * Achado real (testado ao vivo contra o SNS de verdade): logo depois de
 * confirmar a subscription, o próprio SNS manda uma notificação de teste
 * com `Message` em TEXTO PURO ("Successfully subscribed..."), não o JSON de
 * evento do SES — `JSON.parse` cru quebrava o endpoint inteiro (500) nessa
 * mensagem. Não é um evento SES de verdade, então é ignorado sem erro.
 */
export async function processSesEvent(rawMessage: string): Promise<void> {
  let event: { eventType?: string; mail?: { messageId?: string } };
  try {
    event = JSON.parse(rawMessage);
  } catch {
    return;
  }
  const eventType = event.eventType ? SES_EVENT_TYPE_MAP[event.eventType] : undefined;
  const messageId = event.mail?.messageId;
  if (!eventType || !messageId) return;

  const [outboxRow] = await db
    .select({ id: schema.emailOutbox.id })
    .from(schema.emailOutbox)
    .where(eq(schema.emailOutbox.messageId, messageId))
    .limit(1);

  await db.insert(schema.emailEvents).values({
    emailOutboxId: outboxRow?.id,
    messageId,
    eventType,
    payload: event,
  });
}
