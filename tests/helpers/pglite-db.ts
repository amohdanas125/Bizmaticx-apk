import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@/db/schema';
import type { AppDatabase } from '@/db';

export interface TestDbHandle {
  db: AppDatabase;
  close: () => Promise<void>;
}

/**
 * Boots an isolated in-memory PostgreSQL database (PGlite) and applies
 * generated Drizzle SQL migrations so tests execute real PostgreSQL DDL/queries.
 */
export async function createTestDb(): Promise<TestDbHandle> {
  const client = new PGlite();
  const migrationsDir = path.resolve(process.cwd(), 'drizzle');

  if (fs.existsSync(migrationsDir)) {
    const sqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((name) => name.endsWith('.sql'))
      .sort();

    for (const file of sqlFiles) {
      const rawSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const script = rawSql.replaceAll('--> statement-breakpoint', '\n').trim();
      if (script) {
        await client.exec(script);
      }
    }
  }

  const db = drizzle(client, { schema }) as unknown as AppDatabase;
  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}
