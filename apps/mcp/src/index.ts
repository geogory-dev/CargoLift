import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createPool, listTools, runTool } from '@cargolift/analyst-tools';

loadEnv({ path: resolve(process.cwd(), '.env') });
loadEnv({ path: resolve(process.cwd(), '../../.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set');
}

const db = createPool(databaseUrl);
const server = new McpServer({ name: 'cargolift', version: '0.1.0' });

for (const item of listTools()) {
  server.registerTool(
    item.name,
    {
      description: item.description,
      inputSchema: item.schema,
    },
    async (args: unknown) => {
      const result = await runTool(db, item.name, args ?? {});
      return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    },
  );
}

const transport = new StdioServerTransport();
await server.connect(transport);
