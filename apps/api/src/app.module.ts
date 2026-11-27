import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { VerifiedFemaleGuard } from './auth/guards/verified-female.guard';
import { CheckinModule } from './checkin/checkin.module';
import { CoursesModule } from './courses/courses.module';
import { DatabaseModule } from './db/database.module';
import { HealthModule } from './health/health.module';
import { KioskModule } from './kiosk/kiosk.module';
import { LifecycleModule } from './lifecycle/lifecycle.module';
import { MeetsModule } from './meets/meets.module';
import { PodsModule } from './pods/pods.module';
import { PushModule } from './push/push.module';
import { QuizModule } from './quiz/quiz.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { StorageModule } from './storage/storage.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    RealtimeModule,
    PushModule,
    LifecycleModule,
    AuthModule,
    UsersModule,
    CoursesModule,
    PodsModule,
    KioskModule,
    MeetsModule,
    CheckinModule,
    QuizModule,
    TelemetryModule,
    AdminModule,
    StorageModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: VerifiedFemaleGuard,
    },
  ],
})
export class AppModule {}
