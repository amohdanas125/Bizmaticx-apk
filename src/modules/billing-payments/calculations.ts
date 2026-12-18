import { AppError } from '@/lib/api-error';
import type { AgingBucketKey, InvoiceLineItemType, InvoiceStatus } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface InvoiceLineItemInput {
  description: string;
  itemType: InvoiceLineItemType;
  quantity: number;
  unitPricePaise: number;
}

export function formatInvoicePrefixForYear(issueDateIso: string): string {
  const year = issueDateIso.slice(0, 4);
  if (!/^\d{4}$/.test(year)) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid issue date: ${issueDateIso}`);
  }
  return `BMX-${year}`;
}

export function formatInvoiceNumber(issueDateIso: string, sequenceNumber: number): string {
  const prefix = formatInvoicePrefixForYear(issueDateIso);
  return `${prefix}-${String(sequenceNumber).padStart(4, '0')}`;
}

export function computeInvoiceTotals(params: {
  lineItems: readonly InvoiceLineItemInput[];
  discountPaise: number;
  taxPaise?: number;
}) {
  if (params.lineItems.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Invoice must contain at least one line item');
  }
  if (!Number.isInteger(params.discountPaise) || params.discountPaise < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Discount must be a non-negative integer');
  }
  const taxPaise = params.taxPaise ?? 0;
  if (!Number.isInteger(taxPaise) || taxPaise < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Tax must be a non-negative integer');
  }

  let subtotalPaise = 0;
  let includedAdBudgetPaise = 0;

  const normalizedItems = params.lineItems.map((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Line item quantity must be at least 1');
    }
    if (!Number.isInteger(item.unitPricePaise) || item.unitPricePaise < 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Line item unit price must be non-negative');
    }
    const amountPaise = item.quantity * item.unitPricePaise;
    subtotalPaise += amountPaise;
    if (item.itemType === 'ad_budget_passthrough') {
      includedAdBudgetPaise += amountPaise;
    }
    return {
      ...item,
      description: item.description.trim(),
      amountPaise,
    };
  });

  if (params.discountPaise > subtotalPaise) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Discount cannot exceed invoice subtotal');
  }

  const totalPaise = subtotalPaise - params.discountPaise + taxPaise;

  return {
    lineItems: normalizedItems,
    subtotalPaise,
    discountPaise: params.discountPaise,
    taxPaise,
    totalPaise,
    includedAdBudgetPaise,
  };
}

export function computeInvoiceBalanceAndStatus(params: {
  totalPaise: number;
  paidPaise: number;
  creditedPaise: number;
}): {
  outstandingPaise: number;
  status: Extract<InvoiceStatus, 'issued' | 'partially_paid' | 'paid'>;
} {
  const settled = params.paidPaise + params.creditedPaise;
  const outstandingPaise = Math.max(0, params.totalPaise - settled);

  if (outstandingPaise === 0) {
    return { outstandingPaise: 0, status: 'paid' };
  }
  if (params.paidPaise > 0 || params.creditedPaise > 0) {
    return { outstandingPaise, status: 'partially_paid' };
  }
  return { outstandingPaise, status: 'issued' };
}

function parseIsoDateMs(dateIso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!m) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid YYYY-MM-DD date: ${dateIso}`);
  }
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function classifyAgingBucket(
  dueDateIso: string,
  asOfIstDate: string,
): { bucket: AgingBucketKey; daysOverdue: number } {
  const diffDays = Math.round((parseIsoDateMs(asOfIstDate) - parseIsoDateMs(dueDateIso)) / DAY_MS);
  if (diffDays <= 0) {
    return { bucket: 'not_due', daysOverdue: 0 };
  }
  if (diffDays <= 30) {
    return { bucket: 'days_1_30', daysOverdue: diffDays };
  }
  if (diffDays <= 60) {
    return { bucket: 'days_31_60', daysOverdue: diffDays };
  }
  return { bucket: 'days_60_plus', daysOverdue: diffDays };
}
