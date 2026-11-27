import { Global, Module } from '@nestjs/common';
import { PodsModule } from '../pods/pods.module';
import { RealtimeGateway } from './realtime.gateway';

@Global()
@Module({
  imports: [PodsModule],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
