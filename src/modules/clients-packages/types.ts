export const CLIENT_STATUSES = ['prospect', 'active', 'on_hold', 'completed', 'inactive'] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const REMINDER_MODES = ['auto_send', 'draft_only', 'paused'] as const;
export type ClientReminderMode = (typeof REMINDER_MODES)[number];

export const DELIVERABLE_PERIODS = ['monthly', 'weekly', 'total', 'one_time'] as const;
export type DeliverablePeriod = (typeof DELIVERABLE_PERIODS)[number];

export const CONTRACT_LIFECYCLE_STATUSES = ['active', 'paused', 'closed'] as const;
export type ContractLifecycleStatus = (typeof CONTRACT_LIFECYCLE_STATUSES)[number];

export const CONTRACT_APPROVAL_STATUSES = [
  'approved',
  'pending_owner_approval',
  'rejected',
] as const;
export type ContractApprovalStatus = (typeof CONTRACT_APPROVAL_STATUSES)[number];

export const CONTRACT_REQUEST_TYPES = ['renewal', 'upgrade', 'add_on', 'change'] as const;
export type ContractRequestType = (typeof CONTRACT_REQUEST_TYPES)[number];

export const CONTRACT_REQUEST_STATUSES = ['open', 'approved', 'rejected', 'completed'] as const;
export type ContractRequestStatus = (typeof CONTRACT_REQUEST_STATUSES)[number];

export type ContractDisplayStatus =
  | 'Pending Approval'
  | 'Rejected'
  | 'Paused'
  | 'Closed'
  | 'Expired'
  | 'Expiring Soon'
  | 'Active';

export interface PackageDeliverableTemplate {
  serviceName: string;
  quantity: number | null;
  period: DeliverablePeriod;
}

export interface PendingContractPatch {
  packageName?: string;
  agreedPricePaise?: number;
  discountPaise?: number;
  adManagementFeePaise?: number;
  includedAdBudgetPaise?: number;
  durationDays?: number;
  startDate?: string;
  endDate?: string;
  renewalDate?: string | null;
  platforms?: string[];
  exclusions?: string | null;
  paymentSchedule?: string | null;
  lifecycleStatus?: ContractLifecycleStatus;
  statusReason?: string | null;
  deliverables?: PackageDeliverableTemplate[];
  proposedByUserId: string;
  proposedAt: string;
}

export interface ClientSummary {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  email: string | null;
  billingAddress: string | null;
  gstin: string | null;
  status: ClientStatus;
  ownerUserId: string | null;
  notes: string | null;
  autoRemindersEnabled: boolean;
  reminderMode: ClientReminderMode;
  remindersPausedUntil: string | null;
  remindersPauseReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeliverableRecord {
  id: string;
  contractId: string;
  clientId: string;
  serviceName: string;
  quantity: number | null;
  period: DeliverablePeriod;
  usageCount: number;
  remainingCount: number | null;
}

export interface ContractWithDeliverables {
  id: string;
  clientId: string;
  packageId: string | null;
  packageVersion: number | null;
  packageName: string;
  agreedPricePaise: number;
  discountPaise: number;
  netPricePaise: number;
  adManagementFeePaise: number;
  includedAdBudgetPaise: number;
  durationDays: number;
  startDate: string;
  endDate: string;
  renewalDate: string | null;
  platforms: string[];
  exclusions: string | null;
  paymentSchedule: string | null;
  agreementFileKey: string | null;
  version: number;
  lifecycleStatus: ContractLifecycleStatus;
  approvalStatus: ContractApprovalStatus;
  displayStatus: ContractDisplayStatus;
  pendingPatch: PendingContractPatch | null;
  statusReason: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  deliverables: DeliverableRecord[];
}
