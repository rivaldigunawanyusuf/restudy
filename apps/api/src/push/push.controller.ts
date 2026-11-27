import { Body, Controller, Delete, Get, Post } from '@nestjs/common';
import { PushSubscriptionSchema, UnsubscribePushSchema } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators/auth.decorators';
import { PushService } from './push.service';

@Controller('push')
export class PushController {
  constructor(private readonly pushService: PushService) {}

  @Public()
  @Get('vapid-public-key')
  getVapidPublicKey() {
    return this.pushService.getPublicKey();
  }

  @Get('status')
  getStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.pushService.getStatus(user.id);
  }

  @Post('subscribe')
  subscribe(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const dto = PushSubscriptionSchema.parse(body);
    return this.pushService.subscribe(user.id, dto);
  }

  @Delete('subscribe')
  unsubscribe(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const dto = UnsubscribePushSchema.parse(body ?? {});
    return this.pushService.unsubscribe(user.id, dto.endpoint);
  }
}
