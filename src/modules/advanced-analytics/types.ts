import type { BranchOverviewRow } from '@/modules/multi-branch-teams/types';

export const AUTOMATION_RULE_TYPES = [
  'invoice_overdue_digest',
  'package_expiry_alert',
  'lead_stale_followup',
  'task_overdue_digest',
] as const;
export type AutomationRuleType = (typeof AUTOMATION_RULE_TYPES)[number];

export const AUTOMATION_ACTION_MODES = [
  'in_app_notification',
  'reminder_draft_and_notification',
] as const;
export type AutomationActionMode = (typeof AUTOMATION_ACTION_MODES)[number];

export interface MonthlyTrendPoint {
  month: string;
  billedPaise: number;
  collectedPaise: number;
  expensesPaidPaise: number;
  operatingProfitPaise: number;
}

export interface LeadFunnelSummary {
  totalLeads: number;
  openLeads: number;
  wonLeads: number;
  lostLeads: number;
  conversionRatePct: number;
  pipelineValuePaise: number;
  wonValuePaise: number;
  topSources: { source: string; count: number }[];
}

export interface DeliverySlaSummary {
  totalTasks: number;
  completedTasks: number;
  overdueTasks: number;
  taskCompletionRatePct: number;
  totalShoots: number;
  confirmedShoots: number;
  shootConfirmRatePct: number;
  avgWorkRevisions: number;
}

export interface RenewalForecastSummary {
  activeContractsCount: number;
  activeValuePaise: number;
  expiringWithin30DaysCount: number;
  expiringWithin30DaysValuePaise: number;
}

export interface ExecutiveAnalyticsReport {
  months: number;
  includesSalaries: boolean;
  monthlyTrend: MonthlyTrendPoint[];
  funnel: LeadFunnelSummary;
  sla: DeliverySlaSummary;
  renewals: RenewalForecastSummary;
  branches: BranchOverviewRow[];
}

export interface AutomationRuleRecord {
  id: string;
  name: string;
  ruleType: AutomationRuleType;
  daysThreshold: number;
  actionMode: AutomationActionMode;
  isActive: boolean;
  lastRunAt: Date | null;
  lastRunSummaryJson: Record<string, unknown> | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AutomationExecutionResult {
  rulesEvaluated: number;
  notificationsCreated: number;
  reminderDraftsGenerated: number;
  details: { ruleId: string; ruleName: string; matchedCount: number }[];
}
