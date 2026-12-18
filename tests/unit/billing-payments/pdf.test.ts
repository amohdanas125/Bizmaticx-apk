import { describe, expect, it } from 'vitest';
import { generateInvoicePdf, generatePaymentReceiptPdf } from '@/modules/billing-payments/pdf';

describe('billing-payments/pdf', () => {
  it('generates valid Non-GST Invoice and Payment Receipt PDF bytes', async () => {
    const invoicePdf = await generateInvoicePdf({
      clientName: 'Urban Brew Cafe',
      clientPhone: '9800000001',
      clientAddress: 'Mumbai, MH',
      invoice: {
        id: 'inv-1',
        clientId: 'client-1',
        contractId: null,
        invoiceNo: 'BMX-2026-0001',
        issueDate: '2026-12-09',
        dueDate: '2026-12-16',
        subtotalPaise: 2_999_900,
        discountPaise: 0,
        taxPaise: 0,
        totalPaise: 2_999_900,
        includedAdBudgetPaise: 500_000,
        paidPaise: 1_500_000,
        creditedPaise: 0,
        outstandingPaise: 1_499_900,
        status: 'partially_paid',
        notes: 'Dominate Monthly Plan',
        createdBy: 'owner-1',
        approvedBy: 'owner-1',
        approvedAt: new Date(),
        cancelledReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lineItems: [
          {
            id: 'li-1',
            invoiceId: 'inv-1',
            description: 'Dominate Agency Fee',
            itemType: 'package_fee',
            quantity: 1,
            unitPricePaise: 2_499_900,
            amountPaise: 2_499_900,
          },
          {
            id: 'li-2',
            invoiceId: 'inv-1',
            description: 'Included Meta Ad Budget',
            itemType: 'ad_budget_passthrough',
            quantity: 1,
            unitPricePaise: 500_000,
            amountPaise: 500_000,
          },
        ],
      },
    });

    expect(Buffer.from(invoicePdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');

    const receiptPdf = await generatePaymentReceiptPdf({
      clientName: 'Urban Brew Cafe',
      invoiceNo: 'BMX-2026-0001',
      invoiceOutstandingPaise: 1_499_900,
      payment: {
        id: 'pay-1',
        clientId: 'client-1',
        invoiceId: 'inv-1',
        amountPaise: 1_500_000,
        paidAt: '2026-12-09',
        mode: 'upi',
        reference: 'UPI4455667788',
        proofStorageKey: null,
        proofFilename: null,
        proofMimeType: null,
        status: 'recorded',
        notes: null,
        recordedBy: 'owner-1',
        createdAt: new Date(),
      },
    });

    expect(Buffer.from(receiptPdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(Buffer.from(invoicePdf).includes('/Subtype /Image')).toBe(true);
    expect(Buffer.from(receiptPdf).includes('/Subtype /Image')).toBe(true);
  });

  it('renders PAID IN FULL bill PDF with embedded brand logos and applied payment trail', async () => {
    const paidPdf = await generateInvoicePdf({
      clientName: 'Urban Brew Cafe • Pune',
      clientPhone: '9800000001',
      clientAddress: 'Lane 7, Koregaon Park, Pune',
      appliedPayments: [
        {
          paidAt: '2026-12-09',
          mode: 'upi',
          reference: 'UTR-9988776655',
          amountPaise: 2_999_900,
        },
      ],
      invoice: {
        id: 'inv-paid-1',
        clientId: 'client-1',
        contractId: null,
        invoiceNo: 'BMX-2026-0099',
        issueDate: '2026-12-01',
        dueDate: '2026-12-08',
        subtotalPaise: 2_999_900,
        discountPaise: 0,
        taxPaise: 0,
        totalPaise: 2_999_900,
        includedAdBudgetPaise: 500_000,
        paidPaise: 2_999_900,
        creditedPaise: 0,
        outstandingPaise: 0,
        status: 'paid',
        notes: 'Settled in full via UPI',
        createdBy: 'owner-1',
        approvedBy: 'owner-1',
        approvedAt: new Date(),
        cancelledReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lineItems: [
          {
            id: 'li-1',
            invoiceId: 'inv-paid-1',
            description: 'Dominate Agency Retainer (Reels + Ads)',
            itemType: 'package_fee',
            quantity: 1,
            unitPricePaise: 2_499_900,
            amountPaise: 2_499_900,
          },
          {
            id: 'li-2',
            invoiceId: 'inv-paid-1',
            description: 'Included Meta Ad Spend Budget',
            itemType: 'ad_budget_passthrough',
            quantity: 1,
            unitPricePaise: 500_000,
            amountPaise: 500_000,
          },
        ],
      },
    });

    expect(Buffer.from(paidPdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(Buffer.from(paidPdf).includes('/Subtype /Image')).toBe(true);
    expect(paidPdf.byteLength).toBeGreaterThan(10_000);
  });
});
