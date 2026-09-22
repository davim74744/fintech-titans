import { Module } from '@nestjs/common';
import { TurnstileModule } from '../turnstile/turnstile.module.js';
import { PublicConfigController } from './public-config.controller.js';

@Module({
  imports: [TurnstileModule],
  controllers: [PublicConfigController],
})
export class PublicConfigModule {}
