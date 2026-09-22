/**
 * Schemas/tipos Zod compartilhados para os contratos públicos da API
 * (semente para T12). Nenhum import de banco, segredos ou exclusivo de
 * backend pertence a este pacote — ele é consumido por apps/panel e
 * apps/checkout, além de apps/api.
 */
import { z } from 'zod';

export const centsString = z.string().regex(/^-?\d+$/, 'expected a decimal string of centavos');

export const checkoutSessionItemSchema = z.object({
  reference: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().positive(),
  unit_amount: centsString,
});

export const createCheckoutSessionSchema = z.object({
  external_order_id: z.string().min(1),
  currency: z.literal('BRL'),
  items: z.array(checkoutSessionItemSchema).min(1),
  shipping_amount: centsString.default('0'),
  discount_amount: centsString.default('0'),
  customer: z.object({
    name: z.string().min(1),
    email: z.string().email(),
  }),
  return_url: z.string().url(),
  expires_in_seconds: z.number().int().positive().max(86_400).optional(),
});

export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionSchema>;

export const checkoutSessionStatusSchema = z.enum(['open', 'completed', 'expired', 'canceled']);

export const checkoutSessionSchema = z.object({
  id: z.string().min(1),
  external_order_id: z.string().min(1),
  amount: centsString,
  currency: z.literal('BRL'),
  status: checkoutSessionStatusSchema,
  checkout_url: z.string().url(),
});

export type CheckoutSession = z.infer<typeof checkoutSessionSchema>;

export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  code: z.string().optional(),
  request_id: z.string().optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

export * from './realtime.js';
