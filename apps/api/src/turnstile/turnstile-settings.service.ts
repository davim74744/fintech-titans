import { Injectable } from '@nestjs/common';
import {
  readTurnstileSettings,
  type TurnstilePublicConfig,
  writeTurnstileSettings,
} from './turnstile-settings.repo.js';
import { invalidateTurnstileSettingsCache } from './verify-turnstile.js';

@Injectable()
export class TurnstileSettingsService {
  getPublicConfig(): Promise<TurnstilePublicConfig> {
    return readTurnstileSettings();
  }

  async updateConfig(
    actingUserId: string,
    input: TurnstilePublicConfig,
  ): Promise<TurnstilePublicConfig> {
    const updated = await writeTurnstileSettings(actingUserId, input);
    // Sem isto, o pre-check em register-auth-routes.ts continuaria vendo o
    // valor antigo por até CACHE_MS (verify-turnstile.ts) — o admin ligou/
    // desligou agora, precisa valer agora.
    invalidateTurnstileSettingsCache();
    return updated;
  }
}
