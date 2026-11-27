import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '../config/env';
import { createDatabaseConnection } from './client';

export async function runMigrations(connectionString?: string): Promise<void> {
  const url = connectionString ?? loadEnv().DATABASE_URL;
  const { pool, db } = createDatabaseConnection(url);
  const migrationsFolder = resolve(__dirname, '../../drizzle');

  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log('Migrations applied successfully.');
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
