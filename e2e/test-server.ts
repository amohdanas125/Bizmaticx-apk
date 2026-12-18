import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../src/db/schema';
import type { AppDatabase } from '../src/db';
import { seedDefaultPackages } from '../src/modules/clients-packages/seed-packages';
import { seedOwnerAccount } from '../src/modules/identity-access/service';
import { seedDefaultMessageTemplates } from '../src/modules/messaging-automation/service';
import { seedDefaultAutomationRules } from '../src/modules/advanced-analytics/service';

const DB_PORT = Number(process.env.E2E_PG_PORT || '54399');
const APP_PORT = Number(process.env.E2E_APP_PORT || '3100');

async function main() {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizmaticx-e2e-storage-'));
  const pg = new PGlite();

  const migrationsDir = path.resolve(process.cwd(), 'drizzle');
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of sqlFiles) {
    const rawSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const statements = rawSql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await pg.exec(stmt);
    }
  }

  const db = drizzle(pg, { schema }) as unknown as AppDatabase;
  const owner = await seedOwnerAccount(db, {
    name: 'BizmaticX E2E Owner',
    email: 'owner@bizmaticx.com',
    password: 'OwnerPassword!2026',
  });
  await seedDefaultPackages(db, owner.id);
  await seedDefaultMessageTemplates(db, owner.id);
  await seedDefaultAutomationRules(db, owner.id);

  const socketServer = new PGLiteSocketServer({
    db: pg,
    host: '127.0.0.1',
    port: DB_PORT,
    maxConnections: 20,
  });
  await socketServer.start();

  const nextCli = path.resolve(process.cwd(), 'node_modules/next/dist/bin/next');
  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/bizmaticx?sslmode=disable`;

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    DATABASE_URL: databaseUrl,
    AUTH_SECRET: process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex'),
    MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex'),
    PAYMENT_GATEWAY_SANDBOX_SECRET:
      process.env.PAYMENT_GATEWAY_SANDBOX_SECRET || crypto.randomBytes(32).toString('hex'),
    NEXT_PUBLIC_APP_URL: `http://localhost:${APP_PORT}`,
    LOCAL_STORAGE_DIR: storageDir,
  };

  let shuttingDown = false;
  const child: ChildProcess = spawn(process.execPath, [nextCli, 'start', '-p', String(APP_PORT)], {
    stdio: 'inherit',
    env,
  });

  async function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
      await socketServer.stop();
      await pg.close();
      fs.rmSync(storageDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    } finally {
      process.exit(code);
    }
  }

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  child.on('exit', (code) => {
    if (!shuttingDown) {
      void shutdown(code ?? 1);
    }
  });
}

main().catch((err) => {
  console.error('Failed to start E2E test server:', err);
  process.exit(1);
});
