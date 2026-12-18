import { z } from 'zod';
import { getCurrentIstMonthIso, monthToIstDateRange } from './calculations';
import { REPORT_EXPORT_DATASETS, REPORT_EXPORT_FORMATS } from './types';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const isoMonthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const DateRangeQuerySchema = z
  .object({
    fromDate: z.string().regex(isoDateRegex, 'fromDate must be YYYY-MM-DD').optional(),
    toDate: z.string().regex(isoDateRegex, 'toDate must be YYYY-MM-DD').optional(),
  })
  .refine(
    (data) => !data.fromDate || !data.toDate || data.fromDate <= data.toDate,
    { message: 'fromDate must be on or before toDate', path: ['fromDate'] },
  )
  .transform((data) => {
    const defaults = monthToIstDateRange(getCurrentIstMonthIso());
    return {
      fromDate: data.fromDate ?? defaults.fromDate,
      toDate: data.toDate ?? defaults.toDate,
    };
  });

export const MonthQuerySchema = z.object({
  month: z
    .string()
    .regex(isoMonthRegex, 'month must be YYYY-MM')
    .optional()
    .transform((v) => v ?? getCurrentIstMonthIso()),
});

export const ExportQuerySchema = z
  .object({
    format: z.enum(REPORT_EXPORT_FORMATS).default('csv'),
    dataset: z.enum(REPORT_EXPORT_DATASETS).default('summary'),
    fromDate: z.string().regex(isoDateRegex, 'fromDate must be YYYY-MM-DD').optional(),
    toDate: z.string().regex(isoDateRegex, 'toDate must be YYYY-MM-DD').optional(),
  })
  .refine(
    (data) => !data.fromDate || !data.toDate || data.fromDate <= data.toDate,
    { message: 'fromDate must be on or before toDate', path: ['fromDate'] },
  )
  .transform((data) => {
    const defaults = monthToIstDateRange(getCurrentIstMonthIso());
    return {
      format: data.format,
      dataset: data.dataset,
      fromDate: data.fromDate ?? defaults.fromDate,
      toDate: data.toDate ?? defaults.toDate,
    };
  });
