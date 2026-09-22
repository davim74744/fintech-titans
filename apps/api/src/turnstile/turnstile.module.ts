import { Module } from '@nestjs/common';
import { TurnstileController } from './turnstile.controller.js';
import { TurnstileSettingsService } from './turnstile-settings.service.js';

@Module({
  controllers: [TurnstileController],
  providers: [TurnstileSettingsService],
  // Exportado pro PublicConfigModule agregar getPublicConfig() em
  // GET /api/public-config sem duplicar a leitura da tabela.
  exports: [TurnstileSettingsService],
})
export class TurnstileModule {}
