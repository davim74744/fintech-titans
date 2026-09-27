import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import type { Construct } from 'constructs';

export interface SesEventsStackProps extends StackProps {
  /** Nome do configuration set que `packages/email` usa em `SES_CONFIGURATION_SET`. */
  readonly configurationSetName: string;
  /** URL pública do webhook (POST /api/webhooks/ses-events do apps/api). */
  readonly webhookUrl: string;
}

/**
 * MAIL-06 (docs/plan.md): SES configuration set -> tópico SNS (Standard,
 * SES não suporta FIFO, confirmado na doc oficial) -> subscription HTTPS
 * pro webhook próprio. Sem SQS (decisão já tomada no plano — a assinatura
 * HTTPS direta já basta pro volume deste projeto).
 *
 * Achado real (doc oficial "Set up an Amazon SNS event destination"): a
 * policy do tópico que autoriza `ses:Publish` PRECISA condicionar por
 * `aws:SourceArn` = ARN do configuration set (não do domínio/identidade) —
 * outra forma de escopo permitiria qualquer configuration set da conta
 * publicar neste tópico.
 *
 * `rawMessageDelivery` da subscription fica no default (false) de
 * propósito: o endpoint precisa do envelope completo do SNS (Signature,
 * SigningCertURL, TopicArn, etc.) pra validar a mensagem antes de confiar
 * nela — `sns-payload-validator` (apps/api) não teria o que verificar se a
 * entrega fosse "crua".
 */
export class SesEventsStack extends Stack {
  public readonly topic: sns.Topic;
  public readonly configurationSet: ses.CfnConfigurationSet;

  constructor(scope: Construct, id: string, props: SesEventsStackProps) {
    super(scope, id, props);

    this.topic = new sns.Topic(this, 'SesEventsTopic', {
      topicName: 'titans-ses-events',
      displayName: 'Titans Hub - eventos de entrega de e-mail (SES)',
    });

    this.configurationSet = new ses.CfnConfigurationSet(this, 'ConfigurationSet', {
      name: props.configurationSetName,
    });

    const configurationSetArn = `arn:aws:ses:${this.region}:${this.account}:configuration-set/${props.configurationSetName}`;

    this.topic.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AllowSesPublishFromThisConfigurationSet',
        effect: iam.Effect.ALLOW,
        principals: [new iam.ServicePrincipal('ses.amazonaws.com')],
        actions: ['sns:Publish'],
        resources: [this.topic.topicArn],
        conditions: {
          StringEquals: {
            'AWS:SourceAccount': this.account,
            'AWS:SourceArn': configurationSetArn,
          },
        },
      }),
    );

    new ses.CfnConfigurationSetEventDestination(this, 'SnsEventDestination', {
      // `.ref` (não a string crua de `props`) pra o CloudFormation criar a
      // dependência implícita certa — este recurso só pode ser criado
      // depois do configuration set existir.
      configurationSetName: this.configurationSet.ref,
      eventDestination: {
        enabled: true,
        matchingEventTypes: ['BOUNCE', 'COMPLAINT', 'DELIVERY'],
        snsDestination: { topicArn: this.topic.topicArn },
      },
    });

    this.topic.addSubscription(
      new subscriptions.UrlSubscription(props.webhookUrl, {
        protocol: sns.SubscriptionProtocol.HTTPS,
      }),
    );

    new CfnOutput(this, 'TopicArn', {
      value: this.topic.topicArn,
      description:
        'Definir como SES_EVENTS_TOPIC_ARN no .env do sandbox (apps/api valida contra isto pra rejeitar TopicArn inesperado).',
    });
  }
}
