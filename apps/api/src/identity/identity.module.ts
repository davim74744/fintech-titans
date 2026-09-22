import { Module } from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import { MeController } from './me.controller.js';
import { SecurityController } from './security.controller.js';

@Module({
  controllers: [MeController, SecurityController],
  providers: [IdentityService],
  exports: [IdentityService],
})
export class IdentityModule {}
