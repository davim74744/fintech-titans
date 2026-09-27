import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

export interface CloudFrontAssetsStackProps extends StackProps {
  readonly assetsBucketName: string;
  readonly assetsBucketKmsKeyArn: string;
  /** Dominio customizado (ex.: cdn.titanshub.com.br). */
  readonly cdnDomainName: string;
  /** Certificado ACM pro dominio acima — precisa existir em us-east-1, exigencia do CloudFront independente da regiao do resto da stack. */
  readonly cdnCertificateArn: string;
}

/**
 * CDN para o bucket S3 de assets (uploads/exports) ja provisionado fora
 * desta stack. Nao cobre os bundles do painel/site/checkout — esses ja
 * sao cacheados pelo proprio Cloudflare uma vez proxiado (docs/plan.md#7).
 *
 * O bucket e a chave KMS (SSE-KMS) sao importados, nao criados aqui — o
 * CDK so atualiza bucket policy/key policy automaticamente pra recursos
 * donos da propria stack. Pra um bucket importado, `cdk synth` confirma
 * isso com um aviso real do proprio `S3BucketOrigin.withOriginAccessControl`
 * ("Cannot update bucket policy of an imported bucket"); pra uma key
 * importada, `Key.fromKeyArn().addToResourcePolicy()` e um no-op
 * documentado. Por isso os dois passos ficam em scripts separados, a
 * rodar uma vez depois do primeiro `cdk deploy` com os ARNs reais dos
 * outputs desta stack: scripts/grant-cloudfront-s3-access.sh e
 * scripts/grant-cloudfront-kms-access.sh.
 */
export class CloudFrontAssetsStack extends Stack {
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: CloudFrontAssetsStackProps) {
    super(scope, id, props);

    const assetsBucket = s3.Bucket.fromBucketName(this, 'AssetsBucket', props.assetsBucketName);

    // Bucket dos logs de acesso do CloudFront: recurso novo, gerenciado por
    // esta stack (diferente do bucket de assets, que e so importado).
    // OBJECT_WRITER e exigido pela entrega classica de log do CloudFront
    // (grant via ACL), mesmo o resto do projeto preferindo ACLs desligadas.
    const logBucket = new s3.Bucket(this, 'AssetsCdnLogBucket', {
      objectOwnership: s3.ObjectOwnership.OBJECT_WRITER,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ expiration: Duration.days(90) }],
    });

    // Sem Content-Security-Policy aqui de proposito: este bucket serve
    // tipos de arquivo variados (uploads/exports), nao HTML da aplicacao
    // — CSP e responsabilidade de quem serve o HTML (Caddy, ja configurado).
    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, 'AssetsSecurityHeaders', {
      responseHeadersPolicyName: `titans-assets-security-headers-${this.region}`,
      comment: 'Headers de seguranca basicos para os assets servidos via CloudFront',
      securityHeadersBehavior: {
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
      },
    });

    this.distribution = new cloudfront.Distribution(this, 'AssetsDistribution', {
      comment: 'TitansHub - CDN de assets (S3, uploads/exports)',
      domainNames: [props.cdnDomainName],
      certificate: acm.Certificate.fromCertificateArn(
        this,
        'CdnCertificate',
        props.cdnCertificateArn,
      ),
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(assetsBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: securityHeaders,
      },
      enableLogging: true,
      // aws-cdk-lib's own Bucket class isn't exactOptionalPropertyTypes-clean
      // against IBucket (isWebsite?: boolean vs boolean | undefined) — cast,
      // not a real type mismatch.
      logBucket: logBucket as s3.IBucket,
      logFilePrefix: 'cloudfront/',
    });

    const distributionArn = `arn:aws:cloudfront::${this.account}:distribution/${this.distribution.distributionId}`;

    new CfnOutput(this, 'DistributionId', { value: this.distribution.distributionId });
    new CfnOutput(this, 'DistributionDomainName', {
      value: this.distribution.distributionDomainName,
    });
    new CfnOutput(this, 'DistributionArn', { value: distributionArn });
    new CfnOutput(this, 'PostDeploySteps', {
      value:
        `./scripts/grant-cloudfront-s3-access.sh ${props.assetsBucketName} ${distributionArn} ` +
        `&& ./scripts/grant-cloudfront-kms-access.sh ${props.assetsBucketKmsKeyArn} ${distributionArn}`,
      description: 'Rodar uma vez depois do deploy (CDK nao edita policy de recursos importados).',
    });
  }
}
