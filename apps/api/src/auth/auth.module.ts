import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { IdentityModule } from '../identity/identity.module.js';
import { PermissionGuard } from './permission.guard.js';
import { SessionGuard } from './session.guard.js';

/**
 * Guards globais, negar por padrão (seção 5.3A/12): toda rota exige sessão
 * válida a menos que marcada @Public(); toda rota com @RequireAction exige
 * a permissão correspondente. Ordem de registro importa — SessionGuard
 * primeiro popula request.authContext, que PermissionGuard consome.
 */
@Module({
  imports: [IdentityModule],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AuthModule {}
