import { Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { listTools, runTool } from '@cargolift/analyst-tools';
import type { Request, Response } from 'express';
import { Langfuse } from 'langfuse';
import { SessionGuard } from '../auth/guards';
import { capDecision } from '../common/cap';
import { ungroundedNumbers } from '../common/grounding';
import { DatabaseService } from '../database.service';
import { ANALYST_SYSTEM_PROMPT } from './prompt';

@Controller('ai')
@UseGuards(SessionGuard)
export class AiController {
  constructor(private readonly db: DatabaseService) {}

  @Post('ask')
  async ask(@Req() req: Request, @Res() res: Response) {
    const question = String(
      (req.body as { question?: string })?.question ?? '',
    ).trim();
    if (!question || question.length > 2000) {
      res.status(400).json({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Question is required and must be at most 2000 characters.',
      });
      return;
    }
    const userId = req.user?.id ?? null;
    const apiKey =
      process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!apiKey) {
      await this.db.query(
        `INSERT INTO ai_queries (user_id, question, within_daily_cap, answer)
         VALUES ($1, $2, false, 'not sent: GEMINI_API_KEY is not set')`,
        [userId, question],
      );
      res.status(503).json({
        statusCode: 503,
        error: 'Service Unavailable',
        message:
          'The analyst needs a Gemini API key. Set GEMINI_API_KEY. No model call was made.',
      });
      return;
    }

    const slot = await this.reserve(userId, question);
    if (!slot.allowed) {
      res.status(429).json({
        statusCode: 429,
        error: 'Too Many Requests',
        message: `Daily AI question cap of ${slot.cap} reached. No model call was made.`,
      });
      return;
    }

    const collected: unknown[] = [];
    const names: string[] = [];
    const langfuse = this.tracer();
    const trace = langfuse?.trace({
      name: 'cargolift-analyst',
      input: question,
      userId: userId ?? undefined,
    });

    try {
      const ai = await import('ai');
      const google = await import('@ai-sdk/google');
      const tools: import('ai').ToolSet = {};
      for (const item of listTools()) {
        tools[item.name] = ai.tool({
          description: item.description,
          inputSchema: item.schema,
          execute: async (args: unknown) => {
            const result = await runTool(this.db, item.name, args);
            names.push(item.name);
            collected.push(result);
            res.write(
              `data: ${JSON.stringify({ type: 'tool', name: item.name })}\n\n`,
            );
            return result;
          },
        });
      }
      const result = ai.streamText({
        model: google.createGoogleGenerativeAI({ apiKey })(
          process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        ),
        system: ANALYST_SYSTEM_PROMPT,
        prompt: question,
        tools,
        stopWhen: ai.stepCountIs(6),
      });
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      let answer = '';
      for await (const delta of result.textStream) {
        answer += delta;
        res.write(`data: ${JSON.stringify({ type: 'text', delta })}\n\n`);
      }
      const stray = ungroundedNumbers(answer, question, collected);
      const groundingWarning =
        stray.length > 0
          ? `Some numbers in the answer were not in the tool results: ${stray.join(', ')}`
          : null;
      if (groundingWarning) {
        res.write(
          `data: ${JSON.stringify({ type: 'text', delta: `\n\n${groundingWarning}` })}\n\n`,
        );
      }
      trace?.update({ output: answer });
      const generation = trace?.generation({
        name: 'gemini',
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        input: question,
        output: answer,
      });
      generation?.end();
      await langfuse?.flushAsync();
      await this.db.query(
        `UPDATE ai_queries
         SET answer = $2, tools_called = $3::jsonb, langfuse_trace_id = $4, grounding_warning = $5
         WHERE id = $1`,
        [
          slot.id,
          answer,
          JSON.stringify(names),
          trace?.id ?? null,
          groundingWarning,
        ],
      );
      res.write(
        `data: ${JSON.stringify({ type: 'done', groundingWarning, tools: names, traceId: trace?.id ?? null })}\n\n`,
      );
      res.end();
    } catch (error) {
      const message = 'The analyst failed before a complete answer.';
      await this.db.query(
        `UPDATE ai_queries SET answer = $2, grounding_warning = $3 WHERE id = $1`,
        [slot.id, message, error instanceof Error ? error.message : 'error'],
      );
      if (!res.headersSent) {
        res
          .status(503)
          .json({ statusCode: 503, error: 'Service Unavailable', message });
        return;
      }
      res.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
      res.end();
    }
  }

  private tracer(): Langfuse | null {
    const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
    const secretKey = process.env.LANGFUSE_SECRET_KEY;
    if (!publicKey || !secretKey) return null;
    return new Langfuse({
      publicKey,
      secretKey,
      baseUrl: process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com',
    });
  }

  private async reserve(userId: string | null, question: string) {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtext('cargolift_ai_cap'))`,
      );
      const capRow = await client.query<{ value: string }>(
        `SELECT value FROM app_settings WHERE key = 'ai_daily_cap'`,
      );
      const usedRow = await client.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ai_queries
         WHERE within_daily_cap = true
           AND asked_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      );
      const cap = Number(capRow.rows[0]?.value ?? 0);
      const used = Number(usedRow.rows[0]?.n ?? 0);
      const decision = capDecision(used, cap);
      if (!decision.allowed) {
        await client.query(
          `INSERT INTO ai_queries (user_id, question, within_daily_cap, answer)
           VALUES ($1, $2, false, 'blocked: daily cap')`,
          [userId, question],
        );
        await client.query('COMMIT');
        return { allowed: false as const, cap };
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO ai_queries (user_id, question, within_daily_cap)
         VALUES ($1, $2, true) RETURNING id::text`,
        [userId, question],
      );
      await client.query('COMMIT');
      return { allowed: true as const, id: inserted.rows[0].id, cap };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
