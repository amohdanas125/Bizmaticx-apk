import type { Role } from '@/modules/identity-access/types';

export const SUPPORT_CATEGORIES = [
  'deliverables',
  'billing',
  'shoot',
  'ads',
  'access',
  'general',
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_STATUSES = [
  'open',
  'in_progress',
  'waiting_on_client',
  'resolved',
  'closed',
] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export interface SupportTicketRecord {
  id: string;
  clientId: string;
  clientName: string;
  createdByUserId: string;
  createdByName: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  subject: string;
  description: string;
  attachmentStorageKey: string | null;
  attachmentFilename: string | null;
  attachmentMimeType: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupportReplyRecord {
  id: string;
  ticketId: string;
  clientId: string;
  authorUserId: string;
  authorName: string;
  authorRole: Role;
  isInternalNote: boolean;
  body: string;
  createdAt: Date;
}

export interface NotificationItemView {
  id: string;
  source: 'persisted' | 'live_alert';
  type: string;
  title: string;
  body: string;
  href: string;
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationFeedView {
  unreadPersistedCount: number;
  liveAlertCount: number;
  totalBadgeCount: number;
  items: NotificationItemView[];
}
