import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { RealtimeController } from './realtime.controller.js';
import { RealtimeRegistryService } from './realtime-registry.service.js';
import { RealtimeSubscriberService } from './realtime-subscriber.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [RealtimeController],
  providers: [RealtimeRegistryService, RealtimeSubscriberService],
})
export class RealtimeModule {}
