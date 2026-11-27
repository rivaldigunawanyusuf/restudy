import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AdminAnalyticsQuerySchema,
  CreateCourseSchema,
  CreateSyllabusTopicSchema,
  PodBlockSchema,
  TogglePodMaintenanceSchema,
  UserRole,
} from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { AdminService } from './admin.service';

@Roles(UserRole.CAMPUS_STAFF)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Patch('pods/:id/maintenance')
  togglePodMaintenance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const dto = TogglePodMaintenanceSchema.parse(body);
    return this.adminService.togglePodMaintenance(id, dto);
  }

  @Get('pods/blocks')
  listPodBlocks() {
    return this.adminService.listPodBlocks();
  }

  @Post('pods/:id/blocks')
  createPodBlock(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = PodBlockSchema.parse(body);
    return this.adminService.createPodBlock(id, user.id, dto);
  }

  @Delete('blocks/:blockId')
  deletePodBlock(@Param('blockId', ParseUUIDPipe) blockId: string) {
    return this.adminService.deletePodBlock(blockId);
  }

  @Post('courses')
  createCourse(@Body() body: unknown) {
    const dto = CreateCourseSchema.parse(body);
    return this.adminService.createCourse(dto);
  }

  @Post('courses/:id/syllabus')
  addSyllabusTopic(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const dto = CreateSyllabusTopicSchema.parse(body);
    return this.adminService.addSyllabusTopic(id, dto);
  }

  @Get('analytics')
  getAnalytics(@Query() query: Record<string, unknown>) {
    const parsed = AdminAnalyticsQuerySchema.parse(query);
    return this.adminService.getAnalytics(parsed.days ?? 30);
  }

  @Get('export/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="restudy-pilot-telemetry.csv"')
  exportCsv() {
    return this.adminService.exportAnonymizedCsv();
  }
}
