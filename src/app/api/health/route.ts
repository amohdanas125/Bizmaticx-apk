import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { apiError } from '@/lib/api-error';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return Response.json({ status: 'ok', database: 'connected' });
  } catch {
    return apiError(503, 'INTERNAL_ERROR', 'Service temporarily unavailable');
  }
}
