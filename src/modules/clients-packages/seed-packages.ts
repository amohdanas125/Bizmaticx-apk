import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { packages } from '@/db/schema';
import { recordAuditLog } from '@/modules/identity-access/audit';
import type { PackageDeliverableTemplate } from './types';

export interface DefaultPackageDefinition {
  name: string;
  description: string;
  durationDays: number;
  templatePricePaise: number;
  adManagementFeePaise: number;
  includedAdBudgetPaise: number;
  platforms: string[];
  defaultDeliverables: PackageDeliverableTemplate[];
  exclusions: string;
  paymentSchedule: string;
}

export const DEFAULT_BIZMATICX_PACKAGES: DefaultPackageDefinition[] = [
  {
    name: 'Ignite',
    description:
      'Starter monthly social & Meta ads package: 2 creative reels, 8 posters, 1 shoot, video editing, graphic design, and up to 5 Meta Ads setups.',
    durationDays: 30,
    templatePricePaise: 1_299_900,
    adManagementFeePaise: 0,
    includedAdBudgetPaise: 0,
    platforms: ['Instagram', 'Facebook'],
    defaultDeliverables: [
      { serviceName: 'Creative Reel', quantity: 2, period: 'monthly' },
      { serviceName: 'Poster Design', quantity: 8, period: 'monthly' },
      { serviceName: 'Video Shoot (Agency Side)', quantity: 1, period: 'monthly' },
      { serviceName: 'Video Editing', quantity: null, period: 'monthly' },
      { serviceName: 'Graphic Design', quantity: null, period: 'monthly' },
      { serviceName: 'Meta Ads Setup', quantity: 5, period: 'monthly' },
    ],
    exclusions:
      'Meta Ads budget not included. Additional Meta Ads setups beyond 5/month charged at ₹1,000 per setup.',
    paymentSchedule: '100% monthly advance',
  },
  {
    name: 'Elevate',
    description:
      'Growth monthly package: 4 creative reels, 10 posters, 2 agency shoots + 1 on-call shoot, video editing, graphic designing, and up to 8 Meta Ads setups.',
    durationDays: 30,
    templatePricePaise: 1_999_900,
    adManagementFeePaise: 0,
    includedAdBudgetPaise: 0,
    platforms: ['Instagram', 'Facebook'],
    defaultDeliverables: [
      { serviceName: 'Creative Reel', quantity: 4, period: 'monthly' },
      { serviceName: 'Poster Design', quantity: 10, period: 'monthly' },
      { serviceName: 'Video Shoot (Agency Side)', quantity: 2, period: 'monthly' },
      { serviceName: 'Video Shoot (On-Call Client Side)', quantity: 1, period: 'monthly' },
      { serviceName: 'Video Editing', quantity: null, period: 'monthly' },
      { serviceName: 'Graphic Designing', quantity: null, period: 'monthly' },
      { serviceName: 'Meta Ads Setup', quantity: 8, period: 'monthly' },
    ],
    exclusions:
      'Meta Ads budget not included. 2 shoots from BizmaticX side + 1 on-call shoot on client side. Additional Meta Ads setups beyond 8/month charged at ₹1,000 per setup.',
    paymentSchedule: '100% monthly advance',
  },
  {
    name: 'Dominate',
    description:
      'Flagship monthly growth package: 7 creative reels, 10 posters, 3 agency shoots + 1 on-call shoot, unlimited Meta Ads setup, and ₹5,000 monthly Meta Ads budget included.',
    durationDays: 30,
    templatePricePaise: 2_999_900,
    adManagementFeePaise: 0,
    includedAdBudgetPaise: 500_000,
    platforms: ['Instagram', 'Facebook'],
    defaultDeliverables: [
      { serviceName: 'Creative Reel', quantity: 7, period: 'monthly' },
      { serviceName: 'Poster Design', quantity: 10, period: 'monthly' },
      { serviceName: 'Video Shoot (Agency Side)', quantity: 3, period: 'monthly' },
      { serviceName: 'Video Shoot (On-Call Client Side)', quantity: 1, period: 'monthly' },
      { serviceName: 'Video Editing', quantity: null, period: 'monthly' },
      { serviceName: 'Graphic Designing', quantity: null, period: 'monthly' },
      { serviceName: 'Meta Ads Setup (Unlimited)', quantity: null, period: 'monthly' },
    ],
    exclusions:
      'Includes ₹5,000/month Meta Ads spend on client page (tracked separately from agency fee). 3 shoots from BizmaticX side + 1 on-call shoot on client side.',
    paymentSchedule: '100% monthly advance',
  },
];

/** Idempotently seeds BizmaticX default package tiers (Ignite, Elevate, Dominate). */
export async function seedDefaultPackages(
  db: AppDatabase,
  ownerUserId: string,
): Promise<{ createdNames: string[] }> {
  const createdNames: string[] = [];

  await db.transaction(async (tx) => {
    for (const pkg of DEFAULT_BIZMATICX_PACKAGES) {
      const existing = await tx
        .select({ id: packages.id })
        .from(packages)
        .where(eq(packages.name, pkg.name))
        .limit(1);

      if (existing.length > 0) {
        continue;
      }

      const [inserted] = await tx
        .insert(packages)
        .values({
          name: pkg.name,
          description: pkg.description,
          durationDays: pkg.durationDays,
          templatePricePaise: pkg.templatePricePaise,
          adManagementFeePaise: pkg.adManagementFeePaise,
          includedAdBudgetPaise: pkg.includedAdBudgetPaise,
          platformsJson: pkg.platforms,
          defaultDeliverablesJson: pkg.defaultDeliverables,
          exclusions: pkg.exclusions,
          paymentSchedule: pkg.paymentSchedule,
          version: 1,
          active: true,
          createdBy: ownerUserId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ownerUserId,
        action: 'package.seeded',
        entityType: 'package',
        entityId: inserted.id,
        afterJson: {
          name: inserted.name,
          templatePricePaise: inserted.templatePricePaise,
          includedAdBudgetPaise: inserted.includedAdBudgetPaise,
        },
      });

      createdNames.push(inserted.name);
    }
  });

  return { createdNames };
}
