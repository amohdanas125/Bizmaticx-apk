import { describe, expect, it } from 'vitest';
import { computeCplPaise, parseAdsMetricsCsv } from '@/modules/ads-accounting/csv-parser';

describe('ads-accounting/csv-parser', () => {
  it('parses Meta & Google Ads CSV rows cleanly with quotes, INR currency formatting, and CPL calculation', () => {
    const csv = [
      'Campaign name,Reporting starts,Reporting ends,"Amount spent (INR)",Impressions,Reach,Link clicks,Results',
      '"Lead Gen - Festive, Q4",2026-12-01,2026-12-10,"₹4,500.50","25,000",18000,420,15',
      'Awareness Brand Boost,2026-12-01,2026-12-10,1000,12000,9500,80,0',
    ].join('\n');

    const rows = parseAdsMetricsCsv(csv);
    expect(rows.length).toBe(2);
    expect(rows[0].campaignName).toBe('Lead Gen - Festive, Q4');
    expect(rows[0].spendPaise).toBe(450050);
    expect(rows[0].impressions).toBe(25000);
    expect(rows[0].leadsCount).toBe(15);
    expect(rows[0].cplPaise).toBe(computeCplPaise(450050, 15));

    expect(rows[1].leadsCount).toBe(0);
    expect(rows[1].cplPaise).toBe(0);
  });

  it('rejects negative metrics, missing headers, or invalid date ranges', () => {
    expect(() =>
      parseAdsMetricsCsv('Campaign name,Spend\nBad Spend,-50'),
    ).toThrow(/Invalid spend/);
    expect(() =>
      parseAdsMetricsCsv('Foo,Bar\n1,2'),
    ).toThrow(/Campaign Name and Spend/);
    expect(() =>
      parseAdsMetricsCsv(
        'Campaign name,Start date,End date,Spend\nBad Dates,2026-12-10,2026-12-01,100',
      ),
    ).toThrow(/before start date/);
  });
});
