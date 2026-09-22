import { PLATFORM_ROLES } from '@fintech-titans/domain';
import { z } from 'zod';

export const elevateSchema = z.object({
  code: z.string().trim().min(6).max(10),
});
export type ElevateInput = z.infer<typeof elevateSchema>;

export const grantRoleSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(PLATFORM_ROLES),
});
export type GrantRoleInput = z.infer<typeof grantRoleSchema>;
