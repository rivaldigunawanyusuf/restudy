import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { MeetsController } from './meets.controller';
import { MeetsService } from './meets.service';

@Module({
  imports: [StorageModule],
  controllers: [MeetsController],
  providers: [MeetsService],
  exports: [MeetsService],
})
export class MeetsModule {}
