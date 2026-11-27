import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { KioskStateQuerySchema } from '@restudy/shared';
import { Public } from '../auth/decorators/auth.decorators';
import { KioskService } from './kiosk.service';

@Controller('kiosk')
export class KioskController {
  constructor(private readonly kioskService: KioskService) {}

  @Public()
  @Get('demo-links')
  getDemoLinks() {
    return this.kioskService.getDemoLinks();
  }

  @Public()
  @Get('pods/:podId/state')
  getPodKioskState(
    @Param('podId', ParseUUIDPipe) podId: string,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = KioskStateQuerySchema.parse(query);
    return this.kioskService.getPodKioskState(podId, parsed.token);
  }
}
