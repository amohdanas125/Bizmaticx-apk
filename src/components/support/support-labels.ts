import type {
  SupportCategory,
  SupportPriority,
  SupportReplyRecord,
  SupportStatus,
  SupportTicketRecord,
} from '@/modules/support-notifications/types';

export interface SerializedSupportTicket
  extends Omit<SupportTicketRecord, 'resolvedAt' | 'createdAt' | 'updatedAt'> {
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedSupportReply extends Omit<SupportReplyRecord, 'createdAt'> {
  createdAt: string;
}

export function serializeSupportTicket(t: SupportTicketRecord): SerializedSupportTicket {
  return {
    ...t,
    resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function serializeSupportReply(r: SupportReplyRecord): SerializedSupportReply {
  return {
    ...r,
    createdAt: r.createdAt.toISOString(),
  };
}

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  deliverables: 'Deliverables',
  billing: 'Billing & Invoices',
  shoot: 'Shoot Schedule',
  ads: 'Meta Ads / Campaigns',
  access: 'Account Access',
  general: 'General',
};

export const SUPPORT_STATUS_LABELS: Record<SupportStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  waiting_on_client: 'Waiting on Client',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const SUPPORT_STATUS_BADGES: Record<SupportStatus, string> = {
  open: 'bg-rose-100 text-rose-800',
  in_progress: 'bg-sky-100 text-sky-800',
  waiting_on_client: 'bg-amber-100 text-amber-800',
  resolved: 'bg-emerald-100 text-emerald-800',
  closed: 'bg-slate-200 text-slate-700',
};

export const SUPPORT_PRIORITY_BADGES: Record<SupportPriority, string> = {
  low: 'bg-slate-100 text-slate-700',
  medium: 'bg-blue-100 text-blue-800',
  high: 'bg-orange-100 text-orange-800',
  urgent: 'bg-red-100 text-red-800',
};
