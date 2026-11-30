import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from './auth/guards';
import { assertAlertRule } from './common/rules';
import { DatabaseService } from './database.service';

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly db: DatabaseService) {}

  @Get('alert-rules')
  async listRules() {
    const { rows } = await this.db.query(
      `SELECT id::text, name, is_active, scope_type, scope_key, metric, threshold_pct::float8 AS threshold_pct,
              direction, comparison_period, created_at
       FROM alert_rules ORDER BY created_at DESC`,
    );
    return { rules: rows };
  }

  @Post('alert-rules')
  async createRule(@Body() body: Record<string, unknown>, @Req() req: Request) {
    const rule = assertAlertRule({
      name: text(body.name),
      scope_type: text(body.scope_type),
      scope_key: text(body.scope_key),
      threshold_pct: Number(body.threshold_pct),
      direction: text(body.direction),
      comparison_period: text(body.comparison_period),
      is_active: body.is_active !== false,
    });
    const { rows } = await this.db.query(
      `INSERT INTO alert_rules
        (created_by, name, is_active, scope_type, scope_key, threshold_pct, direction, comparison_period)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id::text`,
      [
        req.user?.id ?? null,
        rule.name,
        rule.is_active,
        rule.scope_type,
        rule.scope_key,
        rule.threshold_pct,
        rule.direction,
        rule.comparison_period,
      ],
    );
    return { id: rows[0].id };
  }

  @Patch('alert-rules/:id')
  async patchRule(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (typeof body.is_active === 'boolean' && Object.keys(body).length === 1) {
      const { rows } = await this.db.query(
        `UPDATE alert_rules SET is_active = $2 WHERE id = $1 RETURNING id::text`,
        [id, body.is_active],
      );
      if (!rows[0]) throw new BadRequestException('Alert rule not found.');
      return { id: rows[0].id, is_active: body.is_active };
    }
    const current = await this.db.query(
      `SELECT name, scope_type, scope_key, threshold_pct, direction, comparison_period, is_active
       FROM alert_rules WHERE id = $1`,
      [id],
    );
    if (!current.rows[0])
      throw new BadRequestException('Alert rule not found.');
    const merged = { ...current.rows[0], ...body };
    const rule = assertAlertRule(merged);
    await this.db.query(
      `UPDATE alert_rules
       SET name = $2, is_active = $3, scope_type = $4, scope_key = $5, threshold_pct = $6,
           direction = $7, comparison_period = $8
       WHERE id = $1`,
      [
        id,
        rule.name,
        rule.is_active,
        rule.scope_type,
        rule.scope_key,
        rule.threshold_pct,
        rule.direction,
        rule.comparison_period,
      ],
    );
    return { id };
  }

  @Get('aircraft-types')
  async types() {
    const types = await this.db.query(
      `SELECT icao_type, manufacturer, model_name, body_category, estimated_payload_kg::float8 AS estimated_payload_kg,
              payload_basis, source_document, source_url, notes, updated_at
       FROM aircraft_types ORDER BY icao_type`,
    );
    const payloads = await this.db.query(
      `SELECT icao_type, body_category, estimated_payload_kg::float8 AS estimated_payload_kg,
              payload_basis, source_document, source_url, notes
       FROM payload_assumptions ORDER BY icao_type, body_category`,
    );
    return { aircraft_types: types.rows, payload_assumptions: payloads.rows };
  }

  @Patch('aircraft-types/:icao')
  async patchType(
    @Param('icao') icao: string,
    @Body() body: Record<string, unknown>,
  ) {
    const code = icao.toUpperCase();
    if (!/^[A-Z0-9]{2,4}$/.test(code))
      throw new BadRequestException('ICAO type code looks wrong.');
    const category = body.body_category;
    if (
      category !== undefined &&
      category !== 'freighter' &&
      category !== 'belly' &&
      category !== 'unknown'
    ) {
      throw new BadRequestException(
        'body_category must be freighter, belly, or unknown.',
      );
    }
    if (Array.isArray(body.payloads)) {
      for (const item of body.payloads as Array<Record<string, unknown>>) {
        const kg = item.estimated_payload_kg;
        if (kg === null || kg === '') {
          await this.db.query(
            `DELETE FROM payload_assumptions WHERE icao_type = $1 AND body_category = $2`,
            [code, item.body_category],
          );
          continue;
        }
        if (
          item.body_category !== 'freighter' &&
          item.body_category !== 'belly'
        ) {
          throw new BadRequestException(
            'Payload category must be freighter or belly.',
          );
        }
        if (!item.payload_basis || !item.source_document) {
          throw new BadRequestException(
            'A payload figure needs payload_basis and source_document. Do not leave the source blank.',
          );
        }
        const value = Number(kg);
        if (!Number.isFinite(value) || value < 0 || value > 200000) {
          throw new BadRequestException(
            'Payload kilograms must be between 0 and 200000.',
          );
        }
        await this.db.query(
          `INSERT INTO payload_assumptions
            (icao_type, body_category, estimated_payload_kg, payload_basis, source_document, source_url, notes, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now())
           ON CONFLICT (icao_type, body_category) DO UPDATE SET
            estimated_payload_kg = EXCLUDED.estimated_payload_kg,
            payload_basis = EXCLUDED.payload_basis,
            source_document = EXCLUDED.source_document,
            source_url = EXCLUDED.source_url,
            notes = EXCLUDED.notes,
            updated_at = now()`,
          [
            code,
            item.body_category,
            value,
            item.payload_basis,
            item.source_document,
            item.source_url ?? null,
            item.notes ?? null,
          ],
        );
      }
    }
    if (category !== undefined || body.notes !== undefined) {
      await this.db.query(
        `UPDATE aircraft_types
         SET body_category = COALESCE($2, body_category),
             notes = COALESCE($3, notes),
             updated_at = now()
         WHERE icao_type = $1`,
        [code, category ?? null, body.notes ?? null],
      );
    }
    return { icao_type: code };
  }

  @Get('pipeline-runs')
  async runs() {
    const { rows } = await this.db.query(
      `SELECT id::text, started_at, finished_at, status, source, rows_in, loaded, rejected, flagged, notes
       FROM pipeline_runs ORDER BY started_at DESC LIMIT 50`,
    );
    return { runs: rows };
  }

  @Get('settings')
  async settings() {
    const { rows } = await this.db.query(
      `SELECT key, value FROM app_settings ORDER BY key`,
    );
    return { settings: rows };
  }

  @Patch('settings')
  async patchSettings(@Body() body: { key?: string; value?: string }) {
    const key = body.key ?? '';
    const value = (body.value ?? '').trim();
    if (key === 'ai_daily_cap') {
      const cap = Number(value);
      if (!Number.isInteger(cap) || cap < 0 || cap > 1000) {
        throw new BadRequestException(
          'ai_daily_cap must be an integer from 0 to 1000.',
        );
      }
    } else if (key === 'lookback_days') {
      const days = Number(value);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        throw new BadRequestException(
          'lookback_days must be an integer from 1 to 365.',
        );
      }
    } else if (key === 'in_scope_airports') {
      const codes = value
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean);
      if (
        codes.length === 0 ||
        codes.some((code) => !/^[A-Z]{4}$/.test(code))
      ) {
        throw new BadRequestException(
          'in_scope_airports must be a comma-separated list of ICAO codes.',
        );
      }
    } else {
      throw new BadRequestException('That setting cannot be changed here.');
    }
    await this.db.query(
      `INSERT INTO app_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [
        key,
        key === 'in_scope_airports'
          ? value.toUpperCase().replace(/\s/g, '')
          : value,
      ],
    );
    return { key, value };
  }

  @Get('ai-usage')
  async usage() {
    const cap = await this.db.query<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'ai_daily_cap'`,
    );
    const used = await this.db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ai_queries
       WHERE within_daily_cap = true
         AND asked_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    );
    const recent = await this.db.query(
      `SELECT id::text, asked_at, question, within_daily_cap, langfuse_trace_id, grounding_warning
       FROM ai_queries ORDER BY asked_at DESC LIMIT 20`,
    );
    const capValue = Number(cap.rows[0]?.value ?? 0);
    const usedValue = Number(used.rows[0]?.n ?? 0);
    return {
      cap: capValue,
      used: usedValue,
      remaining: Math.max(0, capValue - usedValue),
      recent: recent.rows,
    };
  }
}
