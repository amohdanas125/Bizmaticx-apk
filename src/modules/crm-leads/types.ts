export const LEAD_STAGES = [
  'new',
  'contacted',
  'meeting',
  'proposal_sent',
  'negotiation',
  'won',
  'lost',
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_ACTIVITY_TYPES = [
  'note',
  'call',
  'meeting',
  'stage_change',
  'converted',
] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

export interface LeadRecord {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  email: string | null;
  source: string;
  stage: LeadStage;
  followUpDate: string | null;
  estimatedValuePaise: number;
  notes: string | null;
  lostReason: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  convertedClientId: string | null;
  convertedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeadActivityRecord {
  id: string;
  leadId: string;
  authorUserId: string;
  authorName: string;
  activityType: LeadActivityType;
  body: string;
  createdAt: Date;
}
