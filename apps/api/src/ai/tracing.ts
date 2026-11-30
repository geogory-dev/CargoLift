import type { LangfuseSpanProcessor } from '@langfuse/otel';
import type { LangfuseClient } from '@langfuse/client';

let processor: LangfuseSpanProcessor | null = null;
let scores: LangfuseClient | null = null;
let started = false;

function maskString(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(
      /\b(?:sk|pk|rk)(?:-lf)?-[A-Za-z0-9_-]{8,}\b|\bAIza[0-9A-Za-z\-_]{20,}\b/g,
      '[secret]',
    );
}

function maskTraceData(data: unknown): unknown {
  if (typeof data === 'string') return maskString(data);
  if (Array.isArray(data)) return data.map((item) => maskTraceData(item));
  if (data && typeof data === 'object') {
    return Object.fromEntries(
      Object.entries(data as Record<string, unknown>).map(([key, value]) => [
        key,
        maskTraceData(value),
      ]),
    );
  }
  return data;
}

function traceEnvironment(): string {
  const raw = (
    process.env.LANGFUSE_TRACING_ENVIRONMENT ||
    process.env.NODE_ENV ||
    'development'
  )
    .trim()
    .toLowerCase();
  if (
    /^[a-z0-9][a-z0-9_-]{0,39}$/.test(raw) &&
    !raw.startsWith('langfuse')
  ) {
    return raw;
  }
  return 'development';
}

export function tracingEnabled(): boolean {
  return started;
}

/**
 * Starts the OpenTelemetry exporter and the AI SDK 7 integration.
 * Call this only after environment variables are loaded. Without both
 * Langfuse keys the analyst still answers and no trace is sent.
 */
export async function startTracing(): Promise<void> {
  if (started) return;
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  if (!publicKey || !secretKey) return;

  const baseUrl =
    process.env.LANGFUSE_BASE_URL?.trim() || 'https://cloud.langfuse.com';
  const [{ NodeSDK }, otel, vercel, ai, client] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@langfuse/otel'),
    import('@langfuse/vercel-ai-sdk'),
    import('ai'),
    import('@langfuse/client'),
  ]);

  processor = new otel.LangfuseSpanProcessor({
    publicKey,
    secretKey,
    baseUrl,
    environment: traceEnvironment(),
    mask: ({ data }) => maskTraceData(data),
  });
  const sdk = new NodeSDK({
    autoDetectResources: false,
    serviceName: 'cargolift-api',
    spanProcessors: [processor],
  });
  sdk.start();
  ai.registerTelemetry(new vercel.LangfuseVercelAiSdkIntegration());
  scores = new client.LangfuseClient({ publicKey, secretKey, baseUrl });
  started = true;
}

export async function flushTraces(): Promise<void> {
  if (!processor && !scores) return;
  try {
    await Promise.all([processor?.forceFlush(), scores?.flush()]);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'error';
    console.error(`Langfuse flush failed. ${message}`);
  }
}

export function recordGrounding(
  traceId: string,
  queryId: string,
  grounded: boolean,
  comment: string | null,
): void {
  if (!scores) return;
  scores.score.create({
    id: `grounded-${queryId}`,
    traceId,
    name: 'grounded',
    value: grounded ? 1 : 0,
    dataType: 'BOOLEAN',
    comment: (
      comment ??
      'Every number in the answer was in the question or the tool results.'
    ).slice(0, 500),
  });
}

/**
 * One analyst question is one trace. The root observation is the agent.
 * Model calls and tool calls from the AI SDK nest under it.
 */
export async function withAnalystTrace<T>(
  args: { question: string; userId: string | null },
  run: () => Promise<T>,
  readOutput: (result: T) => string,
): Promise<{ result: T; traceId: string | null }> {
  if (!started) {
    return { result: await run(), traceId: null };
  }

  const { getActiveTraceId, propagateAttributes, startActiveObservation } =
    await import('@langfuse/tracing');
  let traceId: string | null = null;
  const userId =
    args.userId && args.userId.length <= 200 ? args.userId : undefined;

  const result = await propagateAttributes(
    {
      traceName: 'answer-analyst-question',
      userId,
      tags: ['analyst'],
      metadata: { feature: 'analyst', route: '/api/v1/ai/ask' },
    },
    () =>
      startActiveObservation(
        'answer-analyst-question',
        async (agent) => {
          agent.update({ input: args.question });
          traceId = getActiveTraceId() ?? null;
          try {
            const value = await run();
            agent.update({ output: readOutput(value) });
            return value;
          } catch (error) {
            const detail = error instanceof Error ? error.message : 'error';
            agent.update({
              level: 'ERROR',
              statusMessage: detail.slice(0, 500),
              output: 'The analyst failed before a complete answer.',
            });
            throw error;
          }
        },
        { asType: 'agent' },
      ),
  );

  return { result, traceId };
}
