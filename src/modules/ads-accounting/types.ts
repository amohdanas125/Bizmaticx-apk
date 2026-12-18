export const AD_PLATFORMS = ['meta_ads', 'google_ads'] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export const AD_SNAPSHOT_SOURCES = ['csv_import', 'manual_snapshot', 'meta_api'] as const;
export type AdSnapshotSource = (typeof AD_SNAPSHOT_SOURCES)[number];

export const AD_REPORTING_DISCLAIMER =
  'Reported metrics depend on Meta/Google platform attribution windows and conversion tracking accuracy. Leads or revenue outcomes are never guaranteed solely by ad spend.';

export interface AdSnapshotRecord {
  id: string;
  clientId: string;
  clientName: string;
  platform: AdPlatform;
  campaignName: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  spendPaise: number;
  impressions: number;
  reach: number;
  clicks: number;
  leadsCount: number;
  cplPaise: number;
  source: AdSnapshotSource;
  externalCampaignId: string | null;
  notes: string | null;
  lastUpdatedAt: Date;
  createdByUserId: string;
  createdAt: Date;
}

export interface AdReconciliationRow {
  clientId: string;
  businessName: string;
  agencyFeeBilledPaise: number;
  includedAdBudgetBilledPaise: number;
  clientPaymentsCollectedPaise: number;
  includedAdSpendPaidPaise: number;
  reportedPlatformSpendPaise: number;
  totalImpressions: number;
  totalReach: number;
  totalClicks: number;
  totalLeads: number;
  averageCplPaise: number;
}

export interface AccountingVoucherRow {
  voucherDate: string;
  voucherType: 'Sales Invoice' | 'Receipt' | 'Expense / Payout';
  voucherNo: string;
  partyName: string;
  ledgerCategory: string;
  debitPaise: number;
  creditPaise: number;
  narration: string;
}
