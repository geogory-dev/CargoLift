import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AiController } from './ai/ai.controller';
import { AlertsController } from './alerts.controller';
import { AppController } from './health.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AdminGuard, SessionGuard } from './auth/guards';
import { DatabaseService } from './database.service';
import { ReadController } from './read.controller';

@Module({
  controllers: [
    AppController,
    ReadController,
    AlertsController,
    AuthController,
    AdminController,
    AiController,
  ],
  providers: [DatabaseService, AuthService, SessionGuard, AdminGuard],
})
export class AppModule {}
