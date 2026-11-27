import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  AttachMeetMaterialSchema,
  CreateMeetSchema,
  JoinMeetSchema,
  MeetFilterQuerySchema,
  PresignPdfUploadSchema,
} from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser, OptionalAuth } from '../auth/decorators/auth.decorators';
import { MeetsService } from './meets.service';

@Controller('meets')
export class MeetsController {
  constructor(private readonly meetsService: MeetsService) {}

  @OptionalAuth()
  @Get()
  listMeets(
    @Query() query: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    const parsed = MeetFilterQuerySchema.parse(query);
    return this.meetsService.listMeets(parsed, user);
  }

  @Post()
  createMeet(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const dto = CreateMeetSchema.parse(body);
    return this.meetsService.createMeet(dto, user);
  }

  @OptionalAuth()
  @Get(':id')
  getMeet(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser | null) {
    return this.meetsService.getMeetById(id, user);
  }

  @Post(':id/join')
  joinMeet(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = JoinMeetSchema.parse(body);
    return this.meetsService.joinMeet(id, dto, user);
  }

  @Delete(':id/leave')
  leaveOrCancelMeet(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.meetsService.leaveOrCancelMeet(id, user);
  }

  @Post(':id/materials/presign')
  presignMaterialUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = PresignPdfUploadSchema.parse(body);
    return this.meetsService.presignMaterialUpload(id, dto, user);
  }

  @Post(':id/materials')
  attachMaterial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = AttachMeetMaterialSchema.parse(body);
    return this.meetsService.attachMaterial(id, dto, user);
  }

  @OptionalAuth()
  @Get(':id/materials/:materialId/download')
  getMaterialDownloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
  ) {
    return this.meetsService.getMaterialDownloadUrl(id, materialId);
  }
}
