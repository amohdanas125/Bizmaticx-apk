import type { AuthContext } from '@/modules/identity-access/types';
import type { NotificationFeedView, SupportTicketRecord } from './types';

export type {
  NotificationFeedView,
  NotificationItemView,
  SupportCategory,
  SupportPriority,
  SupportReplyRecord,
  SupportStatus,
  SupportTicketRecord,
} from './types';

export interface SupportNotificationsBoundary {
  listSupportTickets(ctx: AuthContext): Promise<SupportTicketRecord[]>;
  getNotificationFeed(ctx: AuthContext): Promise<NotificationFeedView>;
}
