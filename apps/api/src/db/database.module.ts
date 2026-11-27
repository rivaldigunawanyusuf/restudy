import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { createDatabaseConnection, type Database } from './client';
import * as schema from './schema';

export const DB_POOL = Symbol('DB_POOL');
export const DB_CLIENT = Symbol('DB_CLIENT');

@Global()
@Module({
  providers: [
    {
      provide: DB_POOL,
      useFactory: () => {
        const env = loadEnv();
        return createDatabaseConnection(env.DATABASE_URL).pool;
      },
    },
    {
      provide: DB_CLIENT,
      inject: [DB_POOL],
      useFactory: (pool: Pool): Database => drizzle(pool, { schema }),
    },
  ],
  exports: [DB_POOL, DB_CLIENT],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
