import { describe, expect, it } from 'vitest';
import {
  classifyAgingBucket,
  computeInvoiceBalanceAndStatus,
  computeInvoiceTotals,
  formatInvoiceNumber,
} from '@/modules/billing-payments/calculations';
import { AppError } from '@/lib/api-error';

describe('billing-payments/calculations', () => {
  it('formats sequential BMX-YYYY-NNNN invoice numbers cleanly', () => {
    expect(formatInvoiceNumber('2026-12-09', 1)).toBe('BMX-2026-0001');
    expect(formatInvoiceNumber('2026-01-15', 42)).toBe('BMX-2026-0042');
    expect(formatInvoiceNumber('2027-04-01', 12345)).toBe('BMX-2027-12345');
  });

  it('computes invoice totals and separates ad budget passthrough line items', () => {
    const totals = computeInvoiceTotals({
      lineItems: [
        {
          description: 'Dominate Agency Service Fee',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 2_499_900,
        },
        {
          description: 'Included Monthly Meta Ad Budget',
          itemType: 'ad_budget_passthrough',
          quantity: 1,
          unitPricePaise: 500_000,
        },
        {
          description: 'Additional Meta Ads Setup',
          itemType: 'extra_ad_setup',
          quantity: 2,
          unitPricePaise: 100_000,
        },
      ],
      discountPaise: 100_000,
      taxPaise: 0,
    });

    expect(totals.subtotalPaise).toBe(3_199_900);
    expect(totals.totalPaise).toBe(3_099_900);
    expect(totals.includedAdBudgetPaise).toBe(500_000);
  });

  it('rejects empty line items and discounts exceeding subtotal', () => {
    expect(() =>
      computeInvoiceTotals({ lineItems: [], discountPaise: 0, taxPaise: 0 }),
    ).toThrowError(AppError);

    expect(() =>
      computeInvoiceTotals({
        lineItems: [
          {
            description: 'Ignite',
            itemType: 'package_fee',
            quantity: 1,
            unitPricePaise: 1_299_900,
          },
        ],
        discountPaise: 1_300_000,
        taxPaise: 0,
      }),
    ).toThrowError(AppError);
  });

  it('derives accurate outstanding balance and invoice status after partial payments and credits', () => {
    expect(
      computeInvoiceBalanceAndStatus({
        totalPaise: 2_000_000,
        paidPaise: 0,
        creditedPaise: 0,
      }),
    ).toEqual({ outstandingPaise: 2_000_000, status: 'issued' });

    expect(
      computeInvoiceBalanceAndStatus({
        totalPaise: 2_000_000,
        paidPaise: 750_000,
        creditedPaise: 0,
      }),
    ).toEqual({ outstandingPaise: 1_250_000, status: 'partially_paid' });

    expect(
      computeInvoiceBalanceAndStatus({
        totalPaise: 2_000_000,
        paidPaise: 1_500_000,
        creditedPaise: 500_000,
      }),
    ).toEqual({ outstandingPaise: 0, status: 'paid' });
  });

  it('classifies receivables aging buckets accurately in IST calendar dates', () => {
    expect(classifyAgingBucket('2026-12-10', '2026-12-09')).toEqual({
      bucket: 'not_due',
      daysOverdue: 0,
    });
    expect(classifyAgingBucket('2026-12-09', '2026-12-09')).toEqual({
      bucket: 'not_due',
      daysOverdue: 0,
    });
    expect(classifyAgingBucket('2026-11-15', '2026-12-09')).toEqual({
      bucket: 'days_1_30',
      daysOverdue: 24,
    });
    expect(classifyAgingBucket('2026-11-01', '2026-12-09')).toEqual({
      bucket: 'days_31_60',
      daysOverdue: 38,
    });
    expect(classifyAgingBucket('2026-09-30', '2026-12-09')).toEqual({
      bucket: 'days_60_plus',
      daysOverdue: 70,
    });
  });
});
