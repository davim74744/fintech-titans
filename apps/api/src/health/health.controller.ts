import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { HealthService } from './health.service.js';

@Controller()
@Public()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  live() {
    // Liveness: processo respondendo, sem checar dependências (isto derrubaria
    // o pod por uma falha de Postgres/Redis que `ready` já sinaliza sozinho).
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const result = await this.health.checkReady();
    if (!result.ready) throw new ServiceUnavailableException(result);
    return { status: 'ok', ...result };
  }
}
