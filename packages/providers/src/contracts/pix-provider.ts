/**
 * Contrato do adapter de parceiro (seção 9.1 do plano). Nenhum payload
 * específico do parceiro vaza dessa interface para a camada de domínio.
 * Resultados `unknown` sempre carregam uma referência de operação e nunca
 * significam que é seguro tentar de novo.
 */
import type { Cents } from '@fintech-titans/money';

export type ProviderOutcome<T> =
  | { kind: 'known_success'; value: T }
  | { kind: 'known_failure'; reason: string }
  | { kind: 'pending'; operationId: string }
  | { kind: 'unknown'; operationId: string; reference?: string };

export interface ProviderCapabilities {
  createCharge: boolean;
  queryCharge: boolean;
  createPayout: boolean;
  queryPayout: boolean;
  refund: boolean;
  balanceQuery: boolean;
}

export interface ProviderReference {
  reference: string;
}

export interface ChargeCommand {
  amount: Cents;
  externalOrderId: string;
  idempotencyKey: string;
}

export interface Charge {
  reference: string;
  amount: Cents;
  status: 'pending' | 'paid' | 'expired' | 'canceled' | 'unknown';
}

export interface PayoutCommand {
  amount: Cents;
  beneficiaryId: string;
  idempotencyKey: string;
}

export interface Payout {
  reference: string;
  amount: Cents;
  status: 'processing' | 'succeeded' | 'failed' | 'unknown';
}

export interface PixProvider {
  capabilities(): ProviderCapabilities;
  createCharge(input: ChargeCommand): Promise<ProviderOutcome<Charge>>;
  getCharge(ref: ProviderReference): Promise<ProviderOutcome<Charge>>;
  createPayout(input: PayoutCommand): Promise<ProviderOutcome<Payout>>;
  getPayout(ref: ProviderReference): Promise<ProviderOutcome<Payout>>;
}
