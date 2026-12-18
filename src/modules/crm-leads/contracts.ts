import type { AuthContext } from '@/modules/identity-access/types';
import type { LeadRecord } from './types';

export type { LeadActivityRecord, LeadActivityType, LeadRecord, LeadStage } from './types';

export interface CrmSummaryMetrics {
  totalOpenLeads: number;
  newLeadsCount: number;
  followUpsDueCount: number;
  wonLeadsCount: number;
}

export interface CrmLeadsBoundary {
  listLeads(ctx: AuthContext): Promise<LeadRecord[]>;
  getCrmSummary(ctx: AuthContext): Promise<CrmSummaryMetrics>;
}
