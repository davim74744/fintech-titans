#!/bin/bash
# Passo manual pos-deploy: confirmado ao rodar `cdk synth` (aviso real do
# proprio CDK, nao suposicao) que S3BucketOrigin.withOriginAccessControl()
# so atualiza a bucket policy automaticamente quando o bucket e criado na
# mesma stack — para um bucket importado (o nosso, ja existia antes desta
# stack), a policy precisa desse passo separado.
#
# Uso: rodar uma vez depois do primeiro `cdk deploy` (e de novo se a
# distribuicao mudar), com os valores reais dos outputs da stack:
#   ./grant-cloudfront-s3-access.sh <bucket-name> <cloudfront-distribution-arn>
set -euo pipefail

BUCKET_NAME="${1:?uso: grant-cloudfront-s3-access.sh <bucket-name> <cloudfront-distribution-arn>}"
DISTRIBUTION_ARN="${2:?uso: grant-cloudfront-s3-access.sh <bucket-name> <cloudfront-distribution-arn>}"
ACCOUNT_ID="346327718536"
STATEMENT_SID="AllowCloudFrontServicePrincipalReadOnly"

CURRENT_POLICY=$(aws s3api get-bucket-policy --bucket "$BUCKET_NAME" --output text --query Policy 2>/dev/null || echo '{"Version":"2012-10-17","Statement":[]}')

if echo "$CURRENT_POLICY" | jq -e --arg sid "$STATEMENT_SID" '.Statement[] | select(.Sid == $sid)' > /dev/null; then
  echo "Statement '$STATEMENT_SID' ja existe na policy do bucket, nada a fazer."
  exit 0
fi

NEW_STATEMENT=$(jq -n \
  --arg sid "$STATEMENT_SID" \
  --arg bucketArn "arn:aws:s3:::$BUCKET_NAME" \
  --arg distArn "$DISTRIBUTION_ARN" \
  --arg accountId "$ACCOUNT_ID" \
  '{
    Sid: $sid,
    Effect: "Allow",
    Principal: { Service: "cloudfront.amazonaws.com" },
    Action: "s3:GetObject",
    Resource: ($bucketArn + "/*"),
    Condition: {
      StringEquals: {
        "AWS:SourceArn": $distArn,
        "AWS:SourceAccount": $accountId
      }
    }
  }')

UPDATED_POLICY=$(echo "$CURRENT_POLICY" | jq --argjson stmt "$NEW_STATEMENT" '.Statement += [$stmt]')

aws s3api put-bucket-policy --bucket "$BUCKET_NAME" --policy "$UPDATED_POLICY"

echo "OK: statement '$STATEMENT_SID' adicionado a policy de s3://$BUCKET_NAME para $DISTRIBUTION_ARN."
