import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser, OptionalAuth } from '../auth/decorators/auth.decorators';
import { CoursesService } from './courses.service';

@Controller('courses')
export class CoursesController {
  constructor(private readonly coursesService: CoursesService) {}

  @OptionalAuth()
  @Get()
  listCourses(@CurrentUser() user: AuthenticatedUser | null) {
    return this.coursesService.listActiveCourses(user);
  }

  @OptionalAuth()
  @Get(':id/syllabus')
  getSyllabus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    return this.coursesService.getCourseSyllabus(id, user);
  }
}
