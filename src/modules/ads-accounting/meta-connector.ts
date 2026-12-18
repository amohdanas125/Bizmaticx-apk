import { AppError } from '@/lib/api-error';
import { computeCplPaise, type ParsedAdCsvRow } from './csv-parser';

interface MetaInsightItem {
  campaign_id?: string;
  campaign_name?: string;
  date_start?: string;
  date_stop?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  actions?: Array<{ action_type?: string; value?: string }>;
}

export async function fetchMetaCampaignInsights(params: {
  adAccountId: string;
  since: string;
  until: string;
}): Promise<ParsedAdCsvRow[]> {
  const token = process.env.META_MARKETING_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new AppError(
      503,
      'INTERNAL_ERROR',
      'META_MARKETING_ACCESS_TOKEN is not configured. Upload a Meta/Google Ads CSV export or configure Meta API credentials.',
    );
  }

  const account = params.adAccountId.startsWith('act_')
    ? params.adAccountId
    : `act_${params.adAccountId}`;
  const url = new URL(`https://graph.facebook.com/v21.0/${account}/insights`);
  url.searchParams.set('level', 'campaign');
  url.searchParams.set('fields', 'campaign_id,campaign_name,spend,impressions,reach,clicks,actions');
  url.searchParams.set(
    'time_range',
    JSON.stringify({ since: params.since, until: params.until }),
  );
  url.searchParams.set('limit', '100');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new AppError(
        502,
        'INTERNAL_ERROR',
        `Meta Marketing API sync failed (${res.status})`,
      );
    }
    const json = (await res.json()) as { data?: MetaInsightItem[] };
    const rows = Array.isArray(json.data) ? json.data : [];

    return rows.map((item) => {
      const spendPaise = Math.round(Number(item.spend || '0') * 100);
      const leadAction = (item.actions ?? []).find((a) =>
        ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'].includes(
          a.action_type || '',
        ),
      );
      const leadsCount = Math.round(Number(leadAction?.value || '0'));

      return {
        campaignName: item.campaign_name?.trim() || 'Meta Campaign',
        reportingPeriodStart: item.date_start || params.since,
        reportingPeriodEnd: item.date_stop || params.until,
        spendPaise,
        impressions: Math.round(Number(item.impressions || '0')),
        reach: Math.round(Number(item.reach || '0')),
        clicks: Math.round(Number(item.clicks || '0')),
        leadsCount,
        cplPaise: computeCplPaise(spendPaise, leadsCount),
        externalCampaignId: item.campaign_id ?? null,
      };
    });
  } finally {
    clearTimeout(timer);
  }
}
