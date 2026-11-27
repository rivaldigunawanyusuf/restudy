import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/auth.decorators';
import { HealthService, type HealthReport } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  check(): Promise<HealthReport> {
    return this.healthService.check();
  }
}
