import {
  bigint,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clients } from './clients-packages';
import { users } from './identity';

export const adPlatformEnum = pgEnum('ad_platform', ['meta_ads', 'google_ads']);

export const adSnapshotSourceEnum = pgEnum('ad_snapshot_source', [
  'csv_import',
  'manual_snapshot',
  'meta_api',
]);

export const adCampaignSnapshots = pgTable(
  'ad_campaign_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    platform: adPlatformEnum('platform').notNull(),
    campaignName: text('campaign_name').notNull(),
    reportingPeriodStart: date('reporting_period_start', { mode: 'string' }).notNull(),
    reportingPeriodEnd: date('reporting_period_end', { mode: 'string' }).notNull(),
    spendPaise: bigint('spend_paise', { mode: 'number' }).notNull(),
    impressions: integer('impressions').notNull().default(0),
    reach: integer('reach').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    leadsCount: integer('leads_count').notNull().default(0),
    cplPaise: bigint('cpl_paise', { mode: 'number' }).notNull().default(0),
    source: adSnapshotSourceEnum('source').notNull().default('manual_snapshot'),
    externalCampaignId: text('external_campaign_id'),
    notes: text('notes'),
    lastUpdatedAt: timestamp('last_updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ad_snapshots_client_idx').on(table.clientId),
    index('ad_snapshots_platform_idx').on(table.platform),
    index('ad_snapshots_period_idx').on(table.reportingPeriodStart, table.reportingPeriodEnd),
  ],
);
