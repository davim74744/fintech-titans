import { z } from 'zod';

export const createBeneficiarySchema = z.object({
  name: z.string().trim().min(1).max(200),
  pixKey: z.string().trim().min(1).max(200),
});
export type CreateBeneficiaryInput = z.infer<typeof createBeneficiarySchema>;

/** Seção 8.1 do plano: "valores em JSON como strings de centavos" — nunca number/float. */
export const createReservationSchema = z.object({
  beneficiaryId: z.string().uuid(),
  amountCents: z
    .string()
    .regex(/^[1-9]\d*$/, 'amountCents precisa ser uma string decimal positiva, sem sinal')
    .transform((v) => BigInt(v)),
});
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
