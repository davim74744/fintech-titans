import { z } from 'zod';

/** Um dos dois, dependendo se a conta tem TOTP ativo (security.controller.ts decide qual exigir). */
export const elevateSecuritySchema = z.object({
  password: z.string().min(1).optional(),
  code: z.string().trim().min(6).max(10).optional(),
});
export type ElevateSecurityInput = z.infer<typeof elevateSecuritySchema>;
