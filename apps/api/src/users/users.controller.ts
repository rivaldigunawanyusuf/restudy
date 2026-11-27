import { Body, Controller, Get, Put } from '@nestjs/common';
import { UpdateUserCoursesSchema } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Put('me/courses')
  updateMyCourses(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const dto = UpdateUserCoursesSchema.parse(body);
    return this.usersService.updateEnrolledCourses(user.id, dto);
  }

  @Get('me/stats')
  getMyStats(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getStats(user.id);
  }
}
