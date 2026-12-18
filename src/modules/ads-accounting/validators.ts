import { z } from 'zod';
import { AD_PLATFORMS } from './types';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');

export const CreateAdSnapshotSchema = z
  .object({
    clientId: z.string().uuid('Valid clientId is required'),
    platform: z.enum(AD_PLATFORMS),
    campaignName: z.string().trim().min(2, 'Campaign name is required').max(180),
    reportingPeriodStart: isoDate,
    reportingPeriodEnd: isoDate,
    spendPaise: z.number().int().min(0, 'Spend cannot be negative'),
    impressions: z.number().int().min(0).default(0),
    reach: z.number().int().min(0).default(0),
    clicks: z.number().int().min(0).default(0),
    leadsCount: z.number().int().min(0).default(0),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((d) => d.reportingPeriodEnd >= d.reportingPeriodStart, {
    message: 'Reporting end date cannot be before start date',
    path: ['reportingPeriodEnd'],
  });

export const ImportAdsCsvSchema = z
  .object({
    clientId: z.string().uuid('Valid clientId is required'),
    platform: z.enum(AD_PLATFORMS),
    csvContent: z.string().trim().min(5, 'CSV content is required').max(500_000),
    defaultStartDate: isoDate.optional(),
    defaultEndDate: isoDate.optional(),
  })
  .refine(
    (d) =>
      !d.defaultStartDate || !d.defaultEndDate || d.defaultEndDate >= d.defaultStartDate,
    {
      message: 'Default end date cannot be before start date',
      path: ['defaultEndDate'],
    },
  );

export const MetaSyncSchema = z
  .object({
    clientId: z.string().uuid('Valid clientId is required'),
    adAccountId: z
      .string()
      .trim()
      .regex(/^(act_)?[0-9]{4,32}$/, 'Meta Ad Account ID must be numeric or act_12345'),
    since: isoDate,
    until: isoDate,
  })
  .refine((d) => d.until >= d.since, {
    message: 'End date cannot be before start date',
    path: ['until'],
  });

export const AccountingExportQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  ledger: z.enum(['all', 'invoices', 'receipts', 'expenses']).default('all'),
  format: z.enum(['csv', 'json']).default('csv'),
});
