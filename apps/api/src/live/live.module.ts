import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database.module';
import { LiveController } from './live.controller';
import { LiveService } from './live.service';
import { LiveRegistry } from './registry';

@Module({
  imports: [DatabaseModule],
  controllers: [LiveController],
  providers: [LiveRegistry, LiveService],
})
export class LiveModule {}
