import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { assertClientAccess } from '@/modules/identity-access/guards';
import { runAutomatedPaymentDunning } from '@/modules/messaging-automation/dunning';
import { RunDunningSchema } from '@/modules/messaging-automation/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => ({}));
    const parsed = RunDunningSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid dunning run parameters', parsed.error.flatten());
    }

    const db = getDb();
    if (ctx.role !== 'super_admin' && parsed.data.clientId) {
      const assigned = await listAssignedClientIds(db, ctx.userId);
      assertClientAccess(ctx, parsed.data.clientId, assigned);
    }

    // If manager triggers batch without clientId filter, run only for assigned clients?
    // For batch safety, managers must either filter by their assigned client or Owner runs agency-wide.
    if (ctx.role !== 'super_admin' && !parsed.data.clientId && !parsed.data.invoiceId) {
      const assigned = await listAssignedClientIds(db, ctx.userId);
      if (assigned.length === 0) {
        return Response.json({
          data: {
            istDate: '',
            withinBusinessHours: true,
            skippedOutsideHours: false,
            evaluatedInvoicesCount: 0,
            sentCount: 0,
            draftedCount: 0,
            skippedPausedCount: 0,
            skippedPendingProofCount: 0,
            skippedNotDueYetCount: 0,
            skippedAlreadyDispatchedCount: 0,
            failedCount: 0,
            pushSentCount: 0,
            details: [],
          },
        });
      }
      // Run per assigned client
      const firstSummary = await runAutomatedPaymentDunning(db, {
        actorUserId: ctx.userId,
        clientId: assigned[0],
        dryRun: parsed.data.dryRun,
        forceOutsideHours: parsed.data.forceOutsideHours,
      });
      for (const cid of assigned.slice(1)) {
        const sub = await runAutomatedPaymentDunning(db, {
          actorUserId: ctx.userId,
          clientId: cid,
          dryRun: parsed.data.dryRun,
          forceOutsideHours: parsed.data.forceOutsideHours,
        });
        firstSummary.evaluatedInvoicesCount += sub.evaluatedInvoicesCount;
        firstSummary.sentCount += sub.sentCount;
        firstSummary.draftedCount += sub.draftedCount;
        firstSummary.skippedPausedCount += sub.skippedPausedCount;
        firstSummary.skippedPendingProofCount += sub.skippedPendingProofCount;
        firstSummary.skippedNotDueYetCount += sub.skippedNotDueYetCount;
        firstSummary.skippedAlreadyDispatchedCount += sub.skippedAlreadyDispatchedCount;
        firstSummary.failedCount += sub.failedCount;
        firstSummary.pushSentCount += sub.pushSentCount;
        firstSummary.details.push(...sub.details);
      }
      return Response.json({ data: firstSummary });
    }

    const summary = await runAutomatedPaymentDunning(db, {
      actorUserId: ctx.userId,
      clientId: parsed.data.clientId ?? null,
      invoiceId: parsed.data.invoiceId ?? null,
      dryRun: parsed.data.dryRun,
      forceOutsideHours: parsed.data.forceOutsideHours,
    });

    return Response.json({ data: summary });
  } catch (error) {
    return handleRouteError(error);
  }
}
