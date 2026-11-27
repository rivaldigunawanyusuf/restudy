import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { VerifiedFemaleGuard } from './guards/verified-female.guard';

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, VerifiedFemaleGuard],
  exports: [AuthService, JwtModule, JwtAuthGuard, RolesGuard, VerifiedFemaleGuard],
})
export class AuthModule {}
