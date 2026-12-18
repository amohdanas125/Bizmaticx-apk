import { expect, test } from '@playwright/test';
import {
  MINIMAL_PNG,
  OWNER_EMAIL,
  OWNER_PASSWORD,
  loginTempPasswordViaUi,
  loginViaUi,
  logoutViaUi,
} from './helpers';

test.describe('E2E: Phase 2 Operations (CRM Leads, Shoots, Support Desk & Notifications)', () => {
  test('converts CRM lead, schedules & confirms shoot, isolates internal support notes, and updates notifications', async ({
    page,
  }) => {
    // 1. Owner logs in and adds a CRM Lead, then converts it in 1 click to an active Client
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);
    await page.goto('/admin/leads');

    await page.getByRole('button', { name: 'New Lead' }).click();
    await page.locator('#lead-biz').fill('E2E Glow Studio');
    await page.locator('#lead-contact').fill('Neha Kapoor');
    await page.locator('#lead-phone').fill('+91 9833330001');
    await page.locator('#lead-notes').fill('Looking for Ignite monthly package');
    await page.getByRole('button', { name: 'Save Lead' }).click();

    await expect(page.getByText('Lead "E2E Glow Studio" added to pipeline.')).toBeVisible();
    const glowRow = page.locator('tr', { hasText: 'E2E Glow Studio' }).first();
    await glowRow.getByRole('button', { name: 'Convert to Client' }).click();
    await expect(page.getByText('Converted "E2E Glow Studio" into an active Client.')).toBeVisible();

    // 2. Owner creates a Client Login bound to E2E Glow Studio
    await page.goto('/admin/users');
    await page.locator('#u-name').fill('Neha Portal');
    await page.locator('#u-username').fill('e2e_glow_client');
    await page.locator('#u-role').selectOption('client');
    const glowOpt = page.locator('#u-client-id option', { hasText: 'E2E Glow Studio' }).first();
    const glowClientId = (await glowOpt.getAttribute('value'))!;
    expect(glowClientId).toBeTruthy();
    await page.locator('#u-client-id').selectOption(glowClientId);
    await page.locator('#u-pass').fill('GlowTemp!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@e2e_glow_client')).toBeVisible();

    // 3. Owner schedules a Client Shoot under /operations
    await page.goto('/operations');
    await page.getByRole('button', { name: 'Shoot Calendar' }).click();
    await page.getByRole('button', { name: 'Schedule Shoot' }).click();

    const shootForm = page.locator('form', { hasText: 'Schedule Client Shoot' });
    await shootForm.locator('select').first().selectOption(glowClientId);
    await shootForm.getByPlaceholder('e.g. Monthly Gym Shoot Day').fill('Glow Launch Shoot');
    await shootForm.getByPlaceholder('Studio / Client Location').fill('Bandra Studio 2');
    await shootForm.getByRole('button', { name: 'Save Shoot' }).click();
    await expect(page.getByText('Shoot scheduled.')).toBeVisible();
    await expect(page.getByText('Glow Launch Shoot')).toBeVisible();

    // 4. Client signs in with temp password, confirms upcoming shoot, and opens Support ticket with PNG attachment
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'e2e_glow_client', 'GlowTemp!2026', 'GlowPass!2026');

    await page.goto('/my-work');
    await expect(page.getByText('Glow Launch Shoot')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm Shoot' }).first().click();
    await expect(page.getByText('Confirmed').first()).toBeVisible();

    await page.goto('/my-support');
    await page.getByPlaceholder('e.g. Reel audio adjustment or invoice query').fill('Need IG Bio Update');
    await page.getByPlaceholder('Describe how our team can help...').fill('Please update bio link before 5 PM.');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'bio-proof.png',
      mimeType: 'image/png',
      buffer: MINIMAL_PNG,
    });
    await page.getByRole('button', { name: 'Submit Ticket' }).click();
    await expect(page.getByText('Support ticket submitted. Our team has been notified.')).toBeVisible();
    await expect(page.getByText('Need IG Bio Update').first()).toBeVisible();

    // 5. Owner opens Notification Bell drawer, navigates to /support, posts an Internal Note + Public Reply & marks notifications read
    await logoutViaUi(page);
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    await page.getByRole('button', { name: 'Open notifications' }).click();
    const drawer = page.getByRole('dialog', { name: 'Notifications drawer' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('New Support Ticket from E2E Glow Studio')).toBeVisible();
    await drawer.getByRole('button', { name: 'Mark read' }).click();
    await expect(drawer.getByText(/0 unread/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Close notifications' }).click();

    await page.goto('/support');
    await page.getByRole('button', { name: /Need IG Bio Update/ }).first().click();

    // Post internal staff note (hidden from client)
    await page.getByLabel('Internal Staff Note (hidden from client)').check();
    await page
      .locator('textarea[placeholder*="internal staff note"]')
      .fill('Internal check: wait for password vault access');
    await page.getByRole('button', { name: 'Save Internal Note' }).click();
    await expect(page.getByText('Internal note added.')).toBeVisible();

    // Post public reply visible to client
    await page
      .locator('textarea[placeholder*="visible to the client"]')
      .fill('Bio link updated cleanly!');
    await page.getByRole('button', { name: 'Send Reply' }).click();
    await expect(page.getByText('Reply sent to client.')).toBeVisible();

    // Verify attachment download works (200 OK)
    const attHref = await page.locator('a[href*="/attachment"]').first().getAttribute('href');
    expect(attHref).toBeTruthy();
    const attRes = await page.request.get(attHref!);
    expect(attRes.status()).toBe(200);

    // 6. Client logs back in: sees Public Reply, NEVER sees Internal Staff Note!
    await logoutViaUi(page);
    await loginViaUi(page, 'e2e_glow_client', 'GlowPass!2026');

    await page.goto('/my-support');
    await page.getByRole('button', { name: /Need IG Bio Update/ }).first().click();
    await expect(page.getByText('Bio link updated cleanly!')).toBeVisible();
    await expect(page.getByText('Internal check: wait for password vault access')).toHaveCount(0);
  });
});
