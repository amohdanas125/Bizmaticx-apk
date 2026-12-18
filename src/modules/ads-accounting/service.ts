import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import { adCampaignSnapshots, clients, expenses, invoices, payments } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import {
  formatIstDateFromTimestamp,
  paiseToRupeesString,
  serializeCsvRows,
} from '@/modules/dashboards-reports/calculations';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { computeCplPaise, parseAdsMetricsCsv } from './csv-parser';
import { fetchMetaCampaignInsights } from './meta-connector';
import {
  AD_REPORTING_DISCLAIMER,
  type AccountingVoucherRow,
  type AdPlatform,
  type AdReconciliationRow,
  type AdSnapshotRecord,
} from './types';

async function assertScopedClient(
  db: DbExecutor,
  ctx: AuthContext,
  clientId: string,
): Promise<void> {
  if (ctx.role === 'super_admin' || ctx.role === 'client') {
    assertClientAccess(ctx, clientId);
    return;
  }
  const assigned = await listAssignedClientIds(db, ctx.userId);
  assertClientAccess(ctx, clientId, assigned);
}

async function hydrateSnapshots(
  db: DbExecutor,
  rows: (typeof adCampaignSnapshots.$inferSelect)[],
): Promise<AdSnapshotRecord[]> {
  if (rows.length === 0) return [];
  const clientIds = Array.from(new Set(rows.map((r) => r.clientId)));
  const clientRows = await db
    .select({ id: clients.id, businessName: clients.businessName })
    .from(clients)
    .where(inArray(clients.id, clientIds));
  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));

  return rows.map((r) => ({
    ...r,
    clientName: clientMap.get(r.clientId) ?? 'Client',
  }));
}

export async function listAdSnapshots(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; platform?: AdPlatform; from?: string; to?: string },
): Promise<AdSnapshotRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'client']);

  const conditions = [];
  if (ctx.role === 'client') {
    if (!ctx.clientId) return [];
    conditions.push(eq(adCampaignSnapshots.clientId, ctx.clientId));
  } else if (ctx.role === 'admin_manager') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(adCampaignSnapshots.clientId, assigned));
  }

  if (filter?.clientId) {
    await assertScopedClient(db, ctx, filter.clientId);
    conditions.push(eq(adCampaignSnapshots.clientId, filter.clientId));
  }
  if (filter?.platform) conditions.push(eq(adCampaignSnapshots.platform, filter.platform));
  if (filter?.from) conditions.push(gte(adCampaignSnapshots.reportingPeriodEnd, filter.from));
  if (filter?.to) conditions.push(lte(adCampaignSnapshots.reportingPeriodStart, filter.to));

  const rows = await db
    .select()
    .from(adCampaignSnapshots)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(adCampaignSnapshots.reportingPeriodEnd), desc(adCampaignSnapshots.createdAt));

  return hydrateSnapshots(db, rows);
}

export async function createAdSnapshot(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    platform: AdPlatform;
    campaignName: string;
    reportingPeriodStart: string;
    reportingPeriodEnd: string;
    spendPaise: number;
    impressions?: number;
    reach?: number;
    clicks?: number;
    leadsCount?: number;
    notes?: string | null;
  },
): Promise<AdSnapshotRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClient(db, ctx, input.clientId);

  const [clientRow] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  const leadsCount = input.leadsCount ?? 0;
  const cplPaise = computeCplPaise(input.spendPaise, leadsCount);

  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(adCampaignSnapshots)
      .values({
        clientId: input.clientId,
        platform: input.platform,
        campaignName: input.campaignName.trim(),
        reportingPeriodStart: input.reportingPeriodStart,
        reportingPeriodEnd: input.reportingPeriodEnd,
        spendPaise: input.spendPaise,
        impressions: input.impressions ?? 0,
        reach: input.reach ?? 0,
        clicks: input.clicks ?? 0,
        leadsCount,
        cplPaise,
        source: 'manual_snapshot',
        notes: input.notes?.trim() || null,
        createdByUserId: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'ad_snapshot.created',
      entityType: 'ad_snapshot',
      entityId: inserted.id,
      afterJson: {
        clientId: inserted.clientId,
        platform: inserted.platform,
        spendPaise: inserted.spendPaise,
        leadsCount: inserted.leadsCount,
      },
    });
    return inserted;
  });

  const [hydrated] = await hydrateSnapshots(db, [row]);
  return hydrated;
}

export async function importAdSnapshotsFromCsv(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    platform: AdPlatform;
    csvContent: string;
    defaultStartDate?: string;
    defaultEndDate?: string;
  },
): Promise<AdSnapshotRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClient(db, ctx, input.clientId);

  const parsedRows = parseAdsMetricsCsv(input.csvContent, {
    defaultStartDate: input.defaultStartDate,
    defaultEndDate: input.defaultEndDate,
  });

  const insertedRows = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(adCampaignSnapshots)
      .values(
        parsedRows.map((p) => ({
          clientId: input.clientId,
          platform: input.platform,
          campaignName: p.campaignName,
          reportingPeriodStart: p.reportingPeriodStart,
          reportingPeriodEnd: p.reportingPeriodEnd,
          spendPaise: p.spendPaise,
          impressions: p.impressions,
          reach: p.reach,
          clicks: p.clicks,
          leadsCount: p.leadsCount,
          cplPaise: p.cplPaise,
          source: 'csv_import' as const,
          externalCampaignId: p.externalCampaignId,
          createdByUserId: ctx.userId,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'ad_snapshot.csv_imported',
      entityType: 'ad_snapshot',
      entityId: rows[0].id,
      afterJson: { clientId: input.clientId, platform: input.platform, rowCount: rows.length },
    });

    return rows;
  });

  return hydrateSnapshots(db, insertedRows);
}

export async function syncMetaAdSnapshots(
  db: AppDatabase,
  ctx: AuthContext,
  input: { clientId: string; adAccountId: string; since: string; until: string },
): Promise<AdSnapshotRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClient(db, ctx, input.clientId);

  const synced = await fetchMetaCampaignInsights({
    adAccountId: input.adAccountId,
    since: input.since,
    until: input.until,
  });

  if (synced.length === 0) return [];

  const inserted = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(adCampaignSnapshots)
      .values(
        synced.map((p) => ({
          clientId: input.clientId,
          platform: 'meta_ads' as const,
          campaignName: p.campaignName,
          reportingPeriodStart: p.reportingPeriodStart,
          reportingPeriodEnd: p.reportingPeriodEnd,
          spendPaise: p.spendPaise,
          impressions: p.impressions,
          reach: p.reach,
          clicks: p.clicks,
          leadsCount: p.leadsCount,
          cplPaise: p.cplPaise,
          source: 'meta_api' as const,
          externalCampaignId: p.externalCampaignId,
          createdByUserId: ctx.userId,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'ad_snapshot.meta_synced',
      entityType: 'ad_snapshot',
      entityId: rows[0].id,
      afterJson: { clientId: input.clientId, adAccountId: input.adAccountId, rowCount: rows.length },
    });
    return rows;
  });

  return hydrateSnapshots(db, inserted);
}

export async function getAdSpendReconciliation(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string },
): Promise<{ disclaimer: string; rows: AdReconciliationRow[] }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'client']);

  const clientConditions = [];
  if (ctx.role === 'client') {
    if (!ctx.clientId) return { disclaimer: AD_REPORTING_DISCLAIMER, rows: [] };
    clientConditions.push(eq(clients.id, ctx.clientId));
  } else if (ctx.role === 'admin_manager') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return { disclaimer: AD_REPORTING_DISCLAIMER, rows: [] };
    clientConditions.push(inArray(clients.id, assigned));
  }
  if (filter?.clientId) {
    await assertScopedClient(db, ctx, filter.clientId);
    clientConditions.push(eq(clients.id, filter.clientId));
  }

  const clientRows = await db
    .select({ id: clients.id, businessName: clients.businessName })
    .from(clients)
    .where(clientConditions.length > 0 ? and(...clientConditions) : undefined);

  if (clientRows.length === 0) {
    return { disclaimer: AD_REPORTING_DISCLAIMER, rows: [] };
  }

  const ids = clientRows.map((c) => c.id);
  const [invRows, payRows, adExpenseRows, snapRows] = await Promise.all([
    db
      .select()
      .from(invoices)
      .where(
        and(
          inArray(invoices.clientId, ids),
          inArray(invoices.status, ['issued', 'partially_paid', 'paid']),
        ),
      ),
    db
      .select()
      .from(payments)
      .where(and(inArray(payments.clientId, ids), eq(payments.status, 'recorded'))),
    db
      .select()
      .from(expenses)
      .where(
        and(
          inArray(expenses.clientId, ids),
          eq(expenses.expenseScope, 'client_included_ad_spend'),
          eq(expenses.approvalStatus, 'paid'),
        ),
      ),
    db.select().from(adCampaignSnapshots).where(inArray(adCampaignSnapshots.clientId, ids)),
  ]);

  const rows: AdReconciliationRow[] = clientRows.map((cl) => {
    const cInvs = invRows.filter((i) => i.clientId === cl.id);
    const totalBilled = cInvs.reduce((s, i) => s + i.totalPaise, 0);
    const includedAdBudgetBilledPaise = cInvs.reduce((s, i) => s + i.includedAdBudgetPaise, 0);
    const agencyFeeBilledPaise = Math.max(0, totalBilled - includedAdBudgetBilledPaise);
    const clientPaymentsCollectedPaise = payRows
      .filter((p) => p.clientId === cl.id)
      .reduce((s, p) => s + p.amountPaise, 0);
    const includedAdSpendPaidPaise = adExpenseRows
      .filter((e) => e.clientId === cl.id)
      .reduce((s, e) => s + e.amountPaise, 0);

    const cSnaps = snapRows.filter((s) => s.clientId === cl.id);
    const reportedPlatformSpendPaise = cSnaps.reduce((s, r) => s + r.spendPaise, 0);
    const totalImpressions = cSnaps.reduce((s, r) => s + r.impressions, 0);
    const totalReach = cSnaps.reduce((s, r) => s + r.reach, 0);
    const totalClicks = cSnaps.reduce((s, r) => s + r.clicks, 0);
    const totalLeads = cSnaps.reduce((s, r) => s + r.leadsCount, 0);

    return {
      clientId: cl.id,
      businessName: cl.businessName,
      agencyFeeBilledPaise,
      includedAdBudgetBilledPaise,
      clientPaymentsCollectedPaise,
      includedAdSpendPaidPaise,
      reportedPlatformSpendPaise,
      totalImpressions,
      totalReach,
      totalClicks,
      totalLeads,
      averageCplPaise: computeCplPaise(reportedPlatformSpendPaise, totalLeads),
    };
  });

  return { disclaimer: AD_REPORTING_DISCLAIMER, rows };
}

export async function generateAccountingExport(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    from?: string;
    to?: string;
    ledger?: 'all' | 'invoices' | 'receipts' | 'expenses';
  },
): Promise<{ vouchers: AccountingVoucherRow[]; csv: string }> {
  requireOwnerApproval(ctx);

  const ledger = input.ledger ?? 'all';
  const [clientRows, invRows, payRows, expRows] = await Promise.all([
    db.select({ id: clients.id, businessName: clients.businessName }).from(clients),
    ledger === 'all' || ledger === 'invoices'
      ? db
          .select()
          .from(invoices)
          .where(inArray(invoices.status, ['issued', 'partially_paid', 'paid', 'refunded']))
      : Promise.resolve([]),
    ledger === 'all' || ledger === 'receipts'
      ? db.select().from(payments).where(eq(payments.status, 'recorded'))
      : Promise.resolve([]),
    ledger === 'all' || ledger === 'expenses'
      ? db.select().from(expenses).where(inArray(expenses.approvalStatus, ['approved', 'paid']))
      : Promise.resolve([]),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));
  const inDateWindow = (d: string) => {
    if (input.from && d < input.from) return false;
    if (input.to && d > input.to) return false;
    return true;
  };

  const vouchers: AccountingVoucherRow[] = [];

  for (const inv of invRows) {
    if (!inDateWindow(inv.issueDate)) continue;
    vouchers.push({
      voucherDate: inv.issueDate,
      voucherType: 'Sales Invoice',
      voucherNo: inv.invoiceNo,
      partyName: clientMap.get(inv.clientId) ?? 'Client',
      ledgerCategory:
        inv.includedAdBudgetPaise > 0
          ? 'Retainer + Bundled Ad Spend (Non-GST)'
          : 'Agency Retainer Services (Non-GST)',
      debitPaise: inv.totalPaise,
      creditPaise: 0,
      narration: `Non-GST Invoice ${inv.invoiceNo}; due ${inv.dueDate}`,
    });
  }

  for (const pay of payRows) {
    if (!inDateWindow(pay.paidAt)) continue;
    vouchers.push({
      voucherDate: pay.paidAt,
      voucherType: 'Receipt',
      voucherNo: pay.reference || pay.id.slice(0, 8),
      partyName: clientMap.get(pay.clientId) ?? 'Client',
      ledgerCategory: `Receipt (${pay.mode.toUpperCase()})`,
      debitPaise: 0,
      creditPaise: pay.amountPaise,
      narration: `Collection via ${pay.mode.toUpperCase()}${pay.reference ? ` ref ${pay.reference}` : ''}`,
    });
  }

  for (const exp of expRows) {
    const voucherDate = exp.paidAt ?? exp.expenseDate;
    if (!inDateWindow(voucherDate)) continue;
    vouchers.push({
      voucherDate,
      voucherType: 'Expense / Payout',
      voucherNo: exp.reference || exp.id.slice(0, 8),
      partyName: exp.paidTo,
      ledgerCategory: `${exp.category} (${exp.expenseScope})`,
      debitPaise: exp.amountPaise,
      creditPaise: 0,
      narration: `${exp.approvalStatus.toUpperCase()}${exp.clientId ? ` • Client: ${clientMap.get(exp.clientId) ?? exp.clientId}` : ''}`,
    });
  }

  vouchers.sort(
    (a, b) =>
      a.voucherDate.localeCompare(b.voucherDate) || a.voucherType.localeCompare(b.voucherType),
  );

  const csv = serializeCsvRows(
    [
      'Voucher Date',
      'Voucher Type',
      'Voucher No / Reference',
      'Party / Ledger',
      'Category',
      'Debit (INR)',
      'Credit (INR)',
      'Narration',
    ],
    vouchers.map((v) => [
      v.voucherDate,
      v.voucherType,
      v.voucherNo,
      v.partyName,
      v.ledgerCategory,
      paiseToRupeesString(v.debitPaise),
      paiseToRupeesString(v.creditPaise),
      v.narration,
    ]),
  );

  await recordAuditLog(db, {
    actorUserId: ctx.userId,
    action: 'accounting_export.generated',
    entityType: 'accounting_export',
    entityId: ctx.userId,
    afterJson: {
      ledger,
      from: input.from ?? 'all',
      to: input.to ?? 'all',
      voucherCount: vouchers.length,
      exportedAtIst: formatIstDateFromTimestamp(new Date()),
    },
  });

  return { vouchers, csv };
}
