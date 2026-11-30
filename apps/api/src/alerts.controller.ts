import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from './auth/guards';
import { DatabaseService } from './database.service';

@Controller('alerts')
@UseGuards(SessionGuard)
export class AlertsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@Query('status') status?: string) {
    if (status && !['open', 'ack', 'closed'].includes(status)) {
      throw new BadRequestException('status must be open, ack, or closed.');
    }
    const { rows } = await this.db.query(
      `SELECT e.id::text, e.period_start::text, e.previous_value::float8 AS previous_value,
              e.current_value::float8 AS current_value, e.change_pct::float8 AS change_pct,
              e.message, e.status, e.triggered_at, r.name, r.scope_type, r.scope_key
       FROM alert_events e
       JOIN alert_rules r ON r.id = e.rule_id
       WHERE ($1::text IS NULL OR e.status = $1)
       ORDER BY e.triggered_at DESC
       LIMIT 100`,
      [status ?? null],
    );
    return { alerts: rows };
  }

  @Post(':id/ack')
  async acknowledge(@Param('id') id: string) {
    const { rows } = await this.db.query(
      `UPDATE alert_events SET status = 'ack' WHERE id = $1 AND status = 'open' RETURNING id::text`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Open alert not found.');
    return { id: rows[0].id, status: 'ack' };
  }
}
