import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';
import { normalizePostgresSslMode } from './src/lib/env';

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: normalizePostgresSslMode(process.env.DATABASE_URL ?? ''),
  },
});
