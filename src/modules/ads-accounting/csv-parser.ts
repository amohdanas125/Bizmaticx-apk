import { AppError } from '@/lib/api-error';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';

export function computeCplPaise(spendPaise: number, leadsCount: number): number {
  if (leadsCount <= 0 || spendPaise <= 0) return 0;
  return Math.round(spendPaise / leadsCount);
}

export function parseCsvMatrix(raw: string): string[][] {
  const input = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

export interface ParsedAdCsvRow {
  campaignName: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  spendPaise: number;
  impressions: number;
  reach: number;
  clicks: number;
  leadsCount: number;
  cplPaise: number;
  externalCampaignId: string | null;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseNonNegInt(val: string | undefined, label: string, lineNo: number): number {
  if (!val || val === '-' || val === '--') return 0;
  const cleaned = val.replace(/,/g, '').trim();
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid ${label} on CSV row ${lineNo}`);
  }
  return Math.round(n);
}

function parseSpendToPaise(
  val: string | undefined,
  isAlreadyPaise: boolean,
  lineNo: number,
): number {
  if (!val) {
    throw new AppError(422, 'VALIDATION_ERROR', `Missing spend value on CSV row ${lineNo}`);
  }
  const cleaned = val.replace(/[₹,\s]/g, '').trim();
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid spend value "${val}" on CSV row ${lineNo}`);
  }
  return isAlreadyPaise ? Math.round(n) : Math.round(n * 100);
}

function assertValidIsoDateOrFallback(
  rawVal: string | undefined,
  fallback: string,
  label: string,
  lineNo: number,
): string {
  const val = rawVal?.trim();
  if (!val) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `Invalid ${label} "${val}" on CSV row ${lineNo}; use YYYY-MM-DD`,
    );
  }
  return val;
}

export function parseAdsMetricsCsv(
  csvText: string,
  defaults?: { defaultStartDate?: string; defaultEndDate?: string },
): ParsedAdCsvRow[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'CSV must include a header row and at least one campaign row',
    );
  }
  if (matrix.length > 501) {
    throw new AppError(422, 'VALIDATION_ERROR', 'CSV exceeds maximum 500 rows per import');
  }

  const headers = matrix[0].map(normalizeHeader);
  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.startsWith(a)));

  const campaignCol = findCol(['campaign name', 'campaign']);
  const spendPaiseCol = findCol(['spend paise']);
  const spendInrCol =
    spendPaiseCol >= 0
      ? spendPaiseCol
      : findCol(['spend inr', 'amount spent', 'spend', 'cost']);
  const impressionsCol = findCol(['impressions', 'impr']);
  const reachCol = findCol(['reach']);
  const clicksCol = findCol(['link clicks', 'clicks']);
  const leadsCol = findCol(['leads count', 'leads', 'results', 'conversions']);
  const startCol = findCol(['reporting period start', 'reporting starts', 'start date', 'date']);
  const endCol = findCol(['reporting period end', 'reporting ends', 'end date', 'date']);
  const idCol = findCol(['campaign id', 'external campaign id']);

  if (campaignCol < 0 || spendInrCol < 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'CSV header must include Campaign Name and Spend / Amount Spent columns',
    );
  }

  const today = getIstTodayIso();
  const fallbackStart = defaults?.defaultStartDate ?? today;
  const fallbackEnd = defaults?.defaultEndDate ?? today;

  const parsedRows: ParsedAdCsvRow[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    const lineNo = r + 1;
    const campaignName = cells[campaignCol]?.trim();
    if (!campaignName) {
      throw new AppError(422, 'VALIDATION_ERROR', `Missing campaign name on CSV row ${lineNo}`);
    }

    const spendPaise = parseSpendToPaise(cells[spendInrCol], spendPaiseCol >= 0, lineNo);
    const impressions =
      impressionsCol >= 0 ? parseNonNegInt(cells[impressionsCol], 'impressions', lineNo) : 0;
    const reach = reachCol >= 0 ? parseNonNegInt(cells[reachCol], 'reach', lineNo) : 0;
    const clicks = clicksCol >= 0 ? parseNonNegInt(cells[clicksCol], 'clicks', lineNo) : 0;
    const leadsCount = leadsCol >= 0 ? parseNonNegInt(cells[leadsCol], 'leads', lineNo) : 0;
    const reportingPeriodStart = assertValidIsoDateOrFallback(
      startCol >= 0 ? cells[startCol] : undefined,
      fallbackStart,
      'start date',
      lineNo,
    );
    const reportingPeriodEnd = assertValidIsoDateOrFallback(
      endCol >= 0 ? cells[endCol] : undefined,
      fallbackEnd,
      'end date',
      lineNo,
    );

    if (reportingPeriodEnd < reportingPeriodStart) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `Reporting end date is before start date on CSV row ${lineNo}`,
      );
    }

    parsedRows.push({
      campaignName,
      reportingPeriodStart,
      reportingPeriodEnd,
      spendPaise,
      impressions,
      reach,
      clicks,
      leadsCount,
      cplPaise: computeCplPaise(spendPaise, leadsCount),
      externalCampaignId: idCol >= 0 ? cells[idCol]?.trim() || null : null,
    });
  }

  return parsedRows;
}
