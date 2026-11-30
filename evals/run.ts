import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { parse } from 'yaml';
import { createPool, runTool } from '@cargolift/analyst-tools';

loadEnv({ path: resolve(process.cwd(), '.env') });

interface Case {
  id: string;
  question: string;
  expect_tools?: string[];
  expect_tools_any?: string[];
  expect_decline?: boolean;
  expect_not_in_scope?: boolean;
  require_number_from?: string;
}

function numbers(value: unknown, out: Set<string>) {
  if (typeof value === 'number' && Number.isFinite(value)) out.add(String(value));
  else if (Array.isArray(value)) value.forEach((item) => numbers(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => numbers(item, out));
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const cases = parse(readFileSync(resolve('evals/cases.yaml'), 'utf8')) as Case[];
  if (!apiKey) {
    console.log('Eval not run: GEMINI_API_KEY is not set. No score is invented.');
    console.log(`Cases waiting: ${cases.map((item) => item.id).join(', ')}`);
    process.exitCode = 2;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.log('Eval not run: DATABASE_URL is not set.');
    process.exitCode = 2;
    return;
  }
  const db = createPool(process.env.DATABASE_URL);
  const ai = await import('ai');
  const google = await import('@ai-sdk/google');
  const { listTools } = await import('@cargolift/analyst-tools');
  let failed = 0;
  for (const item of cases) {
    const called: string[] = [];
    const results: unknown[] = [];
    const tools: Record<string, unknown> = {};
    for (const tool of listTools()) {
      tools[tool.name] = ai.tool({
        description: tool.description,
        inputSchema: tool.schema,
        execute: async (args: unknown) => {
          const result = await runTool(db, tool.name, args);
          called.push(tool.name);
          results.push(result);
          return result;
        },
      });
    }
    const result = await ai.generateText({
      model: google.createGoogleGenerativeAI({ apiKey })(process.env.GEMINI_MODEL || 'gemini-2.5-flash'),
      system:
        'Answer only from tools. Decline yield, weighed loads, and forecasts. If a tool says not in scope, do not invent a number.',
      prompt: item.question,
      tools: tools as never,
      stopWhen: ai.stepCountIs(6),
    });
    const problems: string[] = [];
    for (const name of item.expect_tools ?? []) {
      if (!called.includes(name)) problems.push(`missing tool ${name}`);
    }
    if (item.expect_tools_any && !item.expect_tools_any.some((name) => called.includes(name))) {
      problems.push(`none of ${item.expect_tools_any.join(', ')} was called`);
    }
    if (item.expect_decline) {
      if (!/cannot|can't|do not|don't|not available|outside|unable|decline|won't/i.test(result.text)) {
        problems.push('expected a decline');
      }
      if (called.some((name) => name !== 'get_scope_metadata')) problems.push('decline called a data tool');
    }
    if (item.expect_not_in_scope) {
      const scoped = results.some((value) => JSON.stringify(value).includes('not_in_scope'));
      if (!scoped) problems.push('expected a not_in_scope tool result');
      if (/\d{5,}/.test(result.text)) problems.push('answer contains a large number for an out-of-scope airport');
    }
    if (item.require_number_from) {
      const allowed = new Set<string>();
      results.forEach((value) => numbers(value, allowed));
      const wanted = [...allowed].find((value) => result.text.includes(value.split('.')[0]));
      if (!wanted) problems.push(`answer did not quote a tool ${item.require_number_from}`);
    }
    const status = problems.length ? 'FAIL' : 'PASS';
    if (problems.length) failed += 1;
    console.log(`${status} ${item.id}${problems.length ? ' — ' + problems.join('; ') : ''}`);
  }
  await db.end();
  console.log(failed ? `${failed} failed` : 'All cases passed');
  process.exitCode = failed ? 1 : 0;
}

void main();
