import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AiController } from './ai/ai.controller';
import { AlertsController } from './alerts.controller';
import { AppController } from './health.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AdminGuard, SessionGuard } from './auth/guards';
import { DatabaseModule } from './database.module';
import { LiveModule } from './live/live.module';
import { ReadController } from './read.controller';

@Module({
  imports: [DatabaseModule, LiveModule],
  controllers: [
    AppController,
    ReadController,
    AlertsController,
    AuthController,
    AdminController,
    AiController,
  ],
  providers: [AuthService, SessionGuard, AdminGuard],
})
export class AppModule {}
