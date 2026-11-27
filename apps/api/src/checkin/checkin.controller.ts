import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  CheckinRequestSchema,
  HostQrQuerySchema,
  ToggleChecklistSchema,
} from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import { CheckinService } from './checkin.service';

@Controller('meets')
export class CheckinController {
  constructor(private readonly checkinService: CheckinService) {}

  @Get(':id/host-qr')
  getHostQr(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const parsed = HostQrQuerySchema.parse(query);
    return this.checkinService.getHostFallbackQr(id, parsed, user);
  }

  @Post(':id/checkin')
  checkIn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = CheckinRequestSchema.parse(body);
    return this.checkinService.checkIn(id, dto, user);
  }

  @Patch(':id/checklist/:itemId')
  toggleChecklistItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = ToggleChecklistSchema.parse(body);
    return this.checkinService.toggleChecklistItem(id, itemId, dto, user);
  }
}
