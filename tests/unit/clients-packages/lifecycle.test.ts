import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  computeContractDisplayStatus,
  computeDefaultEndDateIso,
  computeNetPricePaise,
  formatInrFromPaise,
  getIstTodayIso,
} from '@/modules/clients-packages/lifecycle';
import { AppError } from '@/lib/api-error';

describe('clients-packages/lifecycle', () => {
  it('computes today date in Asia/Kolkata (IST UTC+05:30) accurately across midnight boundary', () => {
    // 18:20 UTC == 23:50 IST same day
    expect(getIstTodayIso(new Date('2026-12-07T18:20:00Z'))).toBe('2026-12-07');
    // 18:45 UTC == 00:15 IST next day
    expect(getIstTodayIso(new Date('2026-12-07T18:45:00Z'))).toBe('2026-12-08');
  });

  it('computes inclusive end date and renewal date cleanly', () => {
    expect(addDaysIso('2026-12-01', 1)).toBe('2026-12-02');
    expect(computeDefaultEndDateIso('2026-12-01', 30)).toBe('2026-12-30');
    expect(addDaysIso('2026-12-30', 1)).toBe('2026-12-31');
  });

  it('derives display status prioritizing approval, lifecycle, then IST expiry', () => {
    expect(
      computeContractDisplayStatus({
        approvalStatus: 'pending_owner_approval',
        lifecycleStatus: 'active',
        endDate: '2026-12-30',
        todayIst: '2026-12-07',
      }),
    ).toBe('Pending Approval');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'rejected',
        lifecycleStatus: 'active',
        endDate: '2026-12-30',
        todayIst: '2026-12-07',
      }),
    ).toBe('Rejected');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'approved',
        lifecycleStatus: 'paused',
        endDate: '2026-12-30',
        todayIst: '2026-12-07',
      }),
    ).toBe('Paused');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'approved',
        lifecycleStatus: 'closed',
        endDate: '2026-12-30',
        todayIst: '2026-12-07',
      }),
    ).toBe('Closed');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'approved',
        lifecycleStatus: 'active',
        endDate: '2026-12-06',
        todayIst: '2026-12-07',
      }),
    ).toBe('Expired');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'approved',
        lifecycleStatus: 'active',
        endDate: '2026-12-14',
        todayIst: '2026-12-07',
      }),
    ).toBe('Expiring Soon');

    expect(
      computeContractDisplayStatus({
        approvalStatus: 'approved',
        lifecycleStatus: 'active',
        endDate: '2026-12-20',
        todayIst: '2026-12-07',
      }),
    ).toBe('Active');
  });

  it('computes net price in paise and rejects invalid discounts', () => {
    expect(computeNetPricePaise(2_500_000, 250_000)).toBe(2_250_000);
    expect(computeNetPricePaise(2_500_000, 2_500_000)).toBe(0);
    expect(() => computeNetPricePaise(2_500_000, 2_500_001)).toThrowError(AppError);
    expect(() => computeNetPricePaise(-100, 0)).toThrowError(AppError);
    expect(() => computeNetPricePaise(1000, -1)).toThrowError(AppError);
  });

  it('formats INR amounts from paise cleanly', () => {
    expect(formatInrFromPaise(2_500_000)).toBe('₹25,000');
    expect(formatInrFromPaise(2_500_050)).toBe('₹25,000.50');
    expect(formatInrFromPaise(0)).toBe('₹0');
  });
});
