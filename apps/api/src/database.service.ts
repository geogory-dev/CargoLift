import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPool, type Db } from '@cargolift/analyst-tools';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService implements Db, OnModuleDestroy {
  readonly pool: Pool;

  constructor() {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set');
    }
    this.pool = createPool(url);
  }

  async query<T = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<{ rows: T[] }> {
    const result = await this.pool.query(text, params as never[]);
    return { rows: result.rows as T[] };
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
