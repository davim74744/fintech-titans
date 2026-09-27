#!/bin/bash
# Passo manual pos-deploy: a policy de uma chave KMS importada nao pode ser
# editada pelo CDK (Key.fromKeyArn().addToResourcePolicy() e um no-op
# documentado quando a chave nao pertence a stack). O bucket de assets usa
# SSE-KMS, entao o CloudFront so consegue descriptografar os objetos depois
# que este statement existir na policy da chave.
#
# Uso: rodar uma vez depois do primeiro `cdk deploy` (e de novo se a chave
# ou a distribuicao mudarem), com os ARNs reais dos outputs da stack:
#   ./grant-cloudfront-kms-access.sh <kms-key-arn> <cloudfront-distribution-arn>
set -euo pipefail

KMS_KEY_ARN="${1:?uso: grant-cloudfront-kms-access.sh <kms-key-arn> <cloudfront-distribution-arn>}"
DISTRIBUTION_ARN="${2:?uso: grant-cloudfront-kms-access.sh <kms-key-arn> <cloudfront-distribution-arn>}"
ACCOUNT_ID="346327718536"
STATEMENT_SID="AllowCloudFrontServicePrincipalSSE-KMS"

CURRENT_POLICY=$(aws kms get-key-policy --key-id "$KMS_KEY_ARN" --policy-name default --output text --query Policy)

if echo "$CURRENT_POLICY" | jq -e --arg sid "$STATEMENT_SID" '.Statement[] | select(.Sid == $sid)' > /dev/null; then
  echo "Statement '$STATEMENT_SID' ja existe na policy da chave, nada a fazer."
  exit 0
fi

NEW_STATEMENT=$(jq -n \
  --arg sid "$STATEMENT_SID" \
  --arg distArn "$DISTRIBUTION_ARN" \
  --arg accountId "$ACCOUNT_ID" \
  '{
    Sid: $sid,
    Effect: "Allow",
    Principal: { Service: "cloudfront.amazonaws.com" },
    Action: ["kms:Decrypt", "kms:GenerateDataKey*"],
    Resource: "*",
    Condition: {
      StringEquals: {
        "AWS:SourceArn": $distArn,
        "AWS:SourceAccount": $accountId
      }
    }
  }')

UPDATED_POLICY=$(echo "$CURRENT_POLICY" | jq --argjson stmt "$NEW_STATEMENT" '.Statement += [$stmt]')

aws kms put-key-policy \
  --key-id "$KMS_KEY_ARN" \
  --policy-name default \
  --policy "$UPDATED_POLICY"

echo "OK: statement '$STATEMENT_SID' adicionado a policy de $KMS_KEY_ARN para $DISTRIBUTION_ARN."
