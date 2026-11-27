import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { PresignPdfUploadSchema } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import { StorageService } from './storage.service';

@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presign-pdf')
  presignPdfUpload(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const dto = PresignPdfUploadSchema.parse(body);
    return this.storageService.createPresignedPdfUpload(user.id, dto);
  }

  @Get('presign-download')
  presignDownload(@Query('fileKey') fileKey = '') {
    return this.storageService.createPresignedDownloadUrl(fileKey);
  }
}
