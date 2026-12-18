import type { OnboardingProfileSubmission } from '@/db/schema/client-onboarding';

export const ONBOARDING_INVITE_STATUSES = [
  'pending',
  'completed',
  'revoked',
  'expired',
] as const;
export type OnboardingInviteStatus = (typeof ONBOARDING_INVITE_STATUSES)[number];

export interface OnboardingInviteRecord {
  id: string;
  clientId: string | null;
  clientName: string | null;
  leadId: string | null;
  branchId: string | null;
  branchName: string | null;
  inviteeName: string;
  inviteeEmail: string;
  inviteePhone: string;
  suggestedPackageId: string | null;
  suggestedPackageName: string | null;
  status: OnboardingInviteStatus;
  expiresAt: Date;
  completedAt: Date | null;
  submittedProfileJson: OnboardingProfileSubmission | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
}

export interface PublicOnboardingPreview {
  inviteId: string;
  inviteeName: string;
  inviteeEmail: string;
  inviteePhone: string;
  prefillBusinessName: string;
  prefillBillingAddress: string | null;
  prefillGstin: string | null;
  suggestedPackageId: string | null;
  expiresAt: Date;
  packages: {
    id: string;
    name: string;
    description: string | null;
    templatePricePaise: number;
    durationDays: number;
  }[];
}
