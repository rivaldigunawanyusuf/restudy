import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { PodScheduleQuerySchema } from '@restudy/shared';
import { OptionalAuth } from '../auth/decorators/auth.decorators';
import { PodsService } from './pods.service';

@Controller('pods')
export class PodsController {
  constructor(private readonly podsService: PodsService) {}

  @OptionalAuth()
  @Get('live')
  getLiveMap() {
    return this.podsService.getLiveMap();
  }

  @OptionalAuth()
  @Get(':id/schedule')
  getSchedule(@Param('id', ParseUUIDPipe) id: string, @Query() query: Record<string, unknown>) {
    const parsed = PodScheduleQuerySchema.parse(query);
    return this.podsService.getPodSchedule(id, parsed.date);
  }
}
