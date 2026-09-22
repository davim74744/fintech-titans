import { z } from 'zod';

/**
 * `mode`/`siteKey` só fazem sentido junto com `enabled: true` — mas não
 * forçamos essa amarração aqui: o admin pode preencher a site key antes de
 * ativar (preparar a config com calma) sem o formulário reclamar fora de
 * ordem. Quem decide se dá pra ativar de verdade é `verify-turnstile.ts`
 * (falha fechado se faltar `TURNSTILE_SECRET_KEY` no deploy).
 */
export const updateTurnstileSettingsSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['managed', 'invisible']).nullable(),
  siteKey: z.string().trim().min(1).nullable(),
});
export type UpdateTurnstileSettingsInput = z.infer<typeof updateTurnstileSettingsSchema>;
