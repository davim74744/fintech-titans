import { Module } from '@nestjs/common';
import { SesEventsController } from './ses-events.controller.js';

@Module({
  controllers: [SesEventsController],
})
export class WebhooksModule {}
