import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PayoutsModule } from './payouts/payouts.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { PublicConfigModule } from './public-config/public-config.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { TurnstileModule } from './turnstile/turnstile.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    AuthModule,
    HealthModule,
    IdentityModule,
    NotificationsModule,
    OrganizationsModule,
    PayoutsModule,
    PlatformModule,
    PublicConfigModule,
    RealtimeModule,
    TurnstileModule,
    WebhooksModule,
  ],
})
export class AppModule {}
