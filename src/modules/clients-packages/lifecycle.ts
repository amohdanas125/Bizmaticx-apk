import { AppError } from '@/lib/api-error';
import type {
  ContractApprovalStatus,
  ContractDisplayStatus,
  ContractLifecycleStatus,
} from './types';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_DAYS = 7;

export function getIstTodayIso(now = new Date()): string {
  const istDate = new Date(now.getTime() + IST_OFFSET_MS);
  return istDate.toISOString().slice(0, 10);
}

function parseIsoDateToUtcMs(dateIso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid YYYY-MM-DD date: ${dateIso}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms).toISOString().slice(0, 10);
  if (check !== dateIso) {
    throw new AppError(422, 'VALIDATION_ERROR', `Calendar date does not exist: ${dateIso}`);
  }
  return ms;
}

export function addDaysIso(startDateIso: string, days: number): string {
  const baseMs = parseIsoDateToUtcMs(startDateIso);
  return new Date(baseMs + days * DAY_MS).toISOString().slice(0, 10);
}

export function computeDefaultEndDateIso(startDateIso: string, durationDays: number): string {
  return addDaysIso(startDateIso, Math.max(0, durationDays - 1));
}

export function computeContractDisplayStatus(params: {
  approvalStatus: ContractApprovalStatus;
  lifecycleStatus: ContractLifecycleStatus;
  endDate: string;
  todayIst?: string;
}): ContractDisplayStatus {
  if (params.approvalStatus === 'pending_owner_approval') {
    return 'Pending Approval';
  }
  if (params.approvalStatus === 'rejected') {
    return 'Rejected';
  }
  if (params.lifecycleStatus === 'paused') {
    return 'Paused';
  }
  if (params.lifecycleStatus === 'closed') {
    return 'Closed';
  }

  const today = params.todayIst ?? getIstTodayIso();
  const diffDays = Math.round(
    (parseIsoDateToUtcMs(params.endDate) - parseIsoDateToUtcMs(today)) / DAY_MS,
  );

  if (diffDays < 0) return 'Expired';
  if (diffDays <= EXPIRING_SOON_DAYS) return 'Expiring Soon';
  return 'Active';
}

export function computeNetPricePaise(agreedPricePaise: number, discountPaise: number): number {
  if (!Number.isInteger(agreedPricePaise) || agreedPricePaise < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Agreed price must be a non-negative integer');
  }
  if (!Number.isInteger(discountPaise) || discountPaise < 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Discount must be a non-negative integer');
  }
  if (discountPaise > agreedPricePaise) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Discount cannot exceed the agreed package price');
  }
  return agreedPricePaise - discountPaise;
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  const hasFraction = Math.abs(paise % 100) !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rupees);
  return `₹${formatted}`;
}
