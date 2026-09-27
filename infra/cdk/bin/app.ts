#!/usr/bin/env node
import 'source-map-support/register.js';
import { App } from 'aws-cdk-lib';
import { CloudFrontAssetsStack } from '../lib/cloudfront-assets-stack.js';
import { SesEventsStack } from '../lib/ses-events-stack.js';

const app = new App();

const assetsBucketName = app.node.tryGetContext('assetsBucketName') as string | undefined;
const assetsBucketKmsKeyArn = app.node.tryGetContext('assetsBucketKmsKeyArn') as string | undefined;
const cdnDomainName = app.node.tryGetContext('cdnDomainName') as string | undefined;
const cdnCertificateArn = app.node.tryGetContext('cdnCertificateArn') as string | undefined;

if (!assetsBucketName || !assetsBucketKmsKeyArn || !cdnDomainName || !cdnCertificateArn) {
  throw new Error(
    'Faltam contextos obrigatorios. Rode com ' +
      '`-c assetsBucketName=<bucket> -c assetsBucketKmsKeyArn=<arn-da-chave> ' +
      '-c cdnDomainName=<dominio> -c cdnCertificateArn=<arn-do-certificado-acm-us-east-1>`.',
  );
}

new CloudFrontAssetsStack(app, 'TitansAssetsCdnStack', {
  env: {
    account: '346327718536',
    region: 'sa-east-1',
  },
  assetsBucketName,
  assetsBucketKmsKeyArn,
  cdnDomainName,
  cdnCertificateArn,
});

new SesEventsStack(app, 'TitansSesEventsStack', {
  env: {
    account: '346327718536',
    region: 'sa-east-1',
  },
  configurationSetName: 'titans-transactional',
  webhookUrl: 'https://app.titanshub.com.br/api/webhooks/ses-events',
});
