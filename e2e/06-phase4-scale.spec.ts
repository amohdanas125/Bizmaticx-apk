import { expect, test } from '@playwright/test';
import {
  OWNER_EMAIL,
  OWNER_PASSWORD,
  loginViaUi,
  logoutViaUi,
} from './helpers';

test.describe('E2E: Phase 4 Scale (Multi-Branch, Self-Service Onboarding & Executive Analytics)', () => {
  test('creates branch & team, self-onboards client via tokenized link, signs in directly, and runs executive analytics automation', async ({
    page,
  }) => {
    // 1. Owner logs in and creates a new Branch & Team under /admin/branches
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);
    await page.goto('/admin/branches');

    const branchForm = page.locator('form', { hasText: 'Create Branch' });
    await branchForm.getByPlaceholder('Branch Name (e.g. Mumbai HQ)').fill('Bengaluru Studio');
    await branchForm.getByPlaceholder('Code (BOM-HQ)').fill('BLR-01');
    await branchForm.getByPlaceholder('City').fill('Bengaluru');
    await branchForm.getByRole('button', { name: 'Add Branch' }).click();
    await expect(page.getByText('Branch "Bengaluru Studio" created.')).toBeVisible();

    const teamForm = page.locator('form', { hasText: 'Create Team' });
    await teamForm.locator('select').first().selectOption({ label: 'Bengaluru Studio' });
    await teamForm.getByPlaceholder('Team Name (e.g. Video Editing Squad)').fill('BLR Reels Squad');
    await teamForm.getByRole('button', { name: 'Add Team' }).click();
    await expect(page.getByText('Team "BLR Reels Squad" created.')).toBeVisible();

    // 2. Owner mints a tokenized single-use Client Onboarding link for Bengaluru Studio
    await page.goto('/admin/onboarding');
    const inviteForm = page.locator('form', { hasText: 'Generate Client Self-Onboarding Invite Link' });
    await inviteForm.locator('select').nth(1).selectOption({ label: 'Bengaluru Studio' });
    await inviteForm.getByPlaceholder('Client Contact Name').fill('Kavya Rao');
    await inviteForm.getByPlaceholder('Client Email').fill('kavya@kavyaskincare.in');
    await inviteForm.getByPlaceholder('Client Phone / WhatsApp').fill('9855550001');
    await inviteForm.getByRole('button', { name: 'Mint One-Time Onboarding Link' }).click();

    await expect(page.getByText('One-time client onboarding invite link generated.')).toBeVisible();
    const inviteUrl = await page.getByLabel('Generated onboarding invite URL').inputValue();
    expect(inviteUrl).toContain('/onboard/');
    const invitePath = new URL(inviteUrl).pathname;

    // 3. Log out and open the public /onboard/[token] wizard as the invited client
    await logoutViaUi(page);
    await page.goto(invitePath);

    await expect(page.getByText('Complete Your Agency Setup')).toBeVisible();
    await page.locator('#ob-biz').fill('Kavya Skincare Co');
    await page.locator('#ob-brief').fill('Organic skincare social reels and Meta lead ads.');
    await page.locator('#ob-username').fill('e2e_kavya_client');
    await page.locator('#ob-password').fill('KavyaReady!2026');
    await page.getByRole('button', { name: 'Complete Onboarding & Activate Portal' }).click();

    await expect(page.getByText('Welcome to BizmaticX, Kavya Skincare Co!')).toBeVisible();
    await expect(page.getByText('@e2e_kavya_client')).toBeVisible();

    // 4. Client signs in immediately with their self-created password (no forced temp reset)
    await loginViaUi(page, 'e2e_kavya_client', 'KavyaReady!2026');
    await expect(page.getByRole('heading', { name: 'Welcome, Kavya Skincare Co' })).toBeVisible();

    // 5. Owner verifies Bengaluru Studio leaderboard + runs Executive Automation Engine
    await logoutViaUi(page);
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    await page.goto('/admin/analytics');
    await expect(page.getByText('Monthly Cash, Billing & Profit Trend')).toBeVisible();
    await expect(page.getByText('Bengaluru Studio (BLR-01)')).toBeVisible();

    await page.getByRole('button', { name: 'Run Automation Now' }).click();
    await expect(page.getByText(/Evaluated \d+ rule\(s\):/)).toBeVisible();
  });
});
