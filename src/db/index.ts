import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { getDatabaseUrl } from '@/lib/env';

export type AppDatabase = NodePgDatabase<typeof schema>;

/** Minimal Drizzle query/transaction executor shared by NeonDB and PGlite tests. */
export type DbExecutor = Pick<
  AppDatabase,
  'select' | 'insert' | 'update' | 'delete' | 'execute'
>;

export type DbClient = AppDatabase;

const globalForDb = globalThis as unknown as {
  pgPool?: Pool;
  drizzleDb?: AppDatabase;
};

/** Returns singleton Drizzle DB client backed by NeonDB/PostgreSQL connection pool. */
export function getDb(): AppDatabase {
  if (!globalForDb.drizzleDb) {
    const pool = new Pool({
      connectionString: getDatabaseUrl(),
      max: 10,
    });
    globalForDb.pgPool = pool;
    globalForDb.drizzleDb = drizzle(pool, { schema });
  }
  return globalForDb.drizzleDb;
}

export { schema };
