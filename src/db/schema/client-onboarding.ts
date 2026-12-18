import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clients, packages } from './clients-packages';
import { leads } from './crm-leads';
import { users } from './identity';
import { branches } from './multi-branch-teams';

export const onboardingInviteStatusEnum = pgEnum('onboarding_invite_status', [
  'pending',
  'completed',
  'revoked',
  'expired',
]);

export interface OnboardingProfileSubmission {
  gstin?: string | null;
  billingAddress?: string | null;
  brandBrief?: string | null;
  targetAudience?: string | null;
  instagramHandle?: string | null;
  websiteUrl?: string | null;
}

export const clientOnboardingInvites = pgTable(
  'client_onboarding_invites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    inviteeName: text('invitee_name').notNull(),
    inviteeEmail: text('invitee_email').notNull(),
    inviteePhone: text('invitee_phone').notNull(),
    suggestedPackageId: uuid('suggested_package_id').references(() => packages.id, {
      onDelete: 'set null',
    }),
    tokenHash: text('token_hash').notNull().unique(),
    status: onboardingInviteStatusEnum('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    submittedProfileJson: jsonb('submitted_profile_json').$type<OnboardingProfileSubmission | null>(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('onboarding_invites_status_idx').on(table.status),
    index('onboarding_invites_client_idx').on(table.clientId),
  ],
);
