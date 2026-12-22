import { expect, test } from '@playwright/test';
import {
  OWNER_EMAIL,
  OWNER_PASSWORD,
  loginTempPasswordViaUi,
  loginViaUi,
  logoutViaUi,
} from './helpers';

test.describe('E2E: Phase 3 Integrations (Online Payment Gateway, Reminders Queue, Ads & Accounting)', () => {
  test('generates & sends reminder draft, imports Meta Ads CSV, downloads accounting CSV, and completes client Pay Online sandbox flow', async ({
    page,
  }) => {
    // 1. Owner logs in, creates client + user, assigns Dominate contract & issues invoice
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    await page.goto('/admin/clients');
    await page.locator('#c-biz').fill('E2E Zenith Retail');
    await page.locator('#c-contact').fill('Arjun Nair');
    await page.locator('#c-phone').fill('9844440001');
    await page.getByRole('button', { name: 'Create Client' }).click();
    await expect(page.getByText('E2E Zenith Retail')).toBeVisible();

    await page.goto('/admin/users');
    await page.locator('#u-name').fill('Arjun Portal');
    await page.locator('#u-username').fill('e2e_zenith_client');
    await page.locator('#u-role').selectOption('client');
    const zenithOpt = page
      .locator('#u-client-id option', { hasText: 'E2E Zenith Retail' })
      .first();
    const zenithClientId = (await zenithOpt.getAttribute('value'))!;
    expect(zenithClientId).toBeTruthy();
    await page.locator('#u-client-id').selectOption(zenithClientId);
    await page.locator('#u-pass').fill('ZenithTemp!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@e2e_zenith_client')).toBeVisible();

    await page.goto(`/admin/clients/${zenithClientId}`);
    const dominateOption = page.locator('#ct-tpl option', { hasText: 'Dominate' }).first();
    const dominateId = (await dominateOption.getAttribute('value'))!;
    await page.locator('#ct-tpl').selectOption(dominateId);
    await page.getByRole('button', { name: 'Assign & Activate Contract' }).click();
    await expect(page.getByText('Package contract assigned and activated.')).toBeVisible();

    await page.goto('/admin/invoices');
    await page.locator('#inv-client').selectOption(zenithClientId);
    const contractOpt = page.locator('#inv-contract option', { hasText: 'Dominate' }).first();
    const contractId = (await contractOpt.getAttribute('value'))!;
    await page.locator('#inv-contract').selectOption(contractId);
    await page.getByRole('button', { name: 'Generate & Issue Invoice' }).click();
    await expect(page.getByText(/Invoice BMX-\d{4}-\d+ issued\./)).toBeVisible();

    // Verify /admin/clients displays Monthly (Blue), Paid (Green), Unpaid (Red) & Super Admin Bell Voice Alert
    await page.goto('/admin/clients');
    const monthlyAmt = page.locator('.bmx-amt-monthly').first();
    const paidAmt = page.locator('.bmx-amt-paid').first();
    const unpaidAmt = page.locator('.bmx-amt-unpaid').first();
    await expect(monthlyAmt).toBeVisible();
    await expect(paidAmt).toBeVisible();
    await expect(unpaidAmt).toBeVisible();
    const colorCheck = await page.evaluate(() => {
      const m = getComputedStyle(document.querySelector('.bmx-amt-monthly')!).color;
      const p = getComputedStyle(document.querySelector('.bmx-amt-paid')!).color;
      const u = getComputedStyle(document.querySelector('.bmx-amt-unpaid')!).color;
      return { m, p, u };
    });
    expect(colorCheck.m).not.toBe(colorCheck.p);
    expect(colorCheck.p).not.toBe(colorCheck.u);
    expect(colorCheck.m).not.toBe(colorCheck.u);

    await page.getByRole('button', { name: 'Send voice payment alert to E2E Zenith Retail' }).click();
    await expect(page.getByText(/Voice payment alert sent to E2E Zenith Retail|Payment voice notification sent to E2E Zenith Retail/)).toBeVisible();

    // 2. Module 11: Reminders Queue — Generate automated draft & Approve & Send
    await page.goto('/admin/reminders');
    await page.getByRole('button', { name: 'Generate Due Drafts' }).click();
    await expect(page.getByText(/Generated \d+ reminder draft\(s\)/)).toBeVisible();
    await expect(page.getByText('E2E Zenith Retail').first()).toBeVisible();
    await page.getByRole('button', { name: 'Approve & Send' }).first().click();
    await expect(page.getByText(/Reminder dispatched via/)).toBeVisible();

    // 3. Module 12: Ads Analytics CSV import & Owner-only Tally Accounting CSV download
    await page.goto('/admin/ads-reports');
    const csvForm = page.locator('form', { hasText: 'Import Meta / Google Ads CSV' });
    await csvForm.locator('select').first().selectOption(zenithClientId);
    await csvForm
      .locator('textarea')
      .fill(
        'Campaign name,Reporting starts,Reporting ends,Amount spent (INR),Impressions,Reach,Link clicks,Results\nZenith Winter Lead Gen,2026-12-01,2026-12-10,4500,30000,22000,500,15',
      );
    await csvForm.getByRole('button', { name: 'Import Ads CSV' }).click();
    await expect(page.getByText('Imported 1 campaign snapshot(s).')).toBeVisible();
    await expect(page.getByText('Zenith Winter Lead Gen').first()).toBeVisible();

    const acctRes = await page.request.get('/api/reports/accounting-export?ledger=all&format=csv');
    expect(acctRes.status()).toBe(200);
    const acctCsv = await acctRes.text();
    expect(acctCsv).toContain('Sales Invoice');
    expect(acctCsv).toContain('E2E Zenith Retail');

    // Unsigned / invalid Cashfree webhook signature is rejected with 401 before mutation
    const badWebhookRes = await page.request.post('/api/payments/gateway/webhook', {
      headers: {
        'x-webhook-signature': 'aW52YWxpZHNpZ25hdHVyZQ==',
        'x-webhook-timestamp': '1797847500',
      },
      data: { type: 'PAYMENT_SUCCESS_WEBHOOK' },
    });
    expect(badWebhookRes.status()).toBe(401);

    // Owner still has sound toggle + Test Voice control in notifications drawer
    await page.getByRole('button', { name: 'Open notifications' }).click();
    const ownerDrawer = page.getByRole('dialog', { name: 'Notifications drawer' });
    await expect(ownerDrawer).toBeVisible();
    await ownerDrawer.getByRole('button', { name: 'Hindi', exact: true }).click();
    await ownerDrawer.getByRole('button', { name: 'Test Voice' }).click();
    await expect(ownerDrawer.getByText(/Voice reminder preview played|Voice alert/i)).toBeVisible();
    await ownerDrawer.getByRole('button', { name: 'EN + HI Voice', exact: true }).click();
    await ownerDrawer.getByRole('button', { name: 'Close notifications' }).click();

    // 4. Client logs in: sees Ads Performance on /my-reports & completes online payment on /my-payments
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'e2e_zenith_client', 'ZenithTemp!2026', 'ZenithPass!2026');

    // Non-super-admin cannot invoke Super Admin client voice alert endpoint
    const blockedBellRes = await page.request.post(`/api/clients/${zenithClientId}/voice-alert`);
    expect(blockedBellRes.status()).toBe(403);

    await page.goto('/my-reports');
    await expect(page.getByText('Zenith Winter Lead Gen').first()).toBeVisible();

    await page.goto('/my-payments');
    await page.getByRole('button', { name: 'Pay Online' }).first().click();
    await page.getByRole('button', { name: 'Proceed to Pay' }).click();

    const sbxDialog = page.getByRole('dialog', { name: 'Gateway sandbox checkout' });
    await expect(sbxDialog).toBeVisible();
    await sbxDialog.getByRole('button', { name: 'Complete Test Payment' }).click();
    await expect(page.getByText(/Online payment captured for BMX-/)).toBeVisible();
    await expect(page.getByText('GATEWAY').first()).toBeVisible();

    // Verify client notification bell exposes payment voice mode selector & serves audio clips
    const enRes = await page.request.get('/audio/payment-due-en.mp3');
    expect(enRes.status()).toBe(200);
    const hiRes = await page.request.get('/audio/payment-due-hi.mp3');
    expect(hiRes.status()).toBe(200);

    await page.getByRole('button', { name: 'Open notifications' }).click();
    const drawer = page.getByRole('dialog', { name: 'Notifications drawer' });
    await expect(drawer).toBeVisible();
    // Client cannot mute voice alerts, trigger manual Test Voice, or pick Chime-only
    await expect(drawer.getByRole('button', { name: 'Test Voice' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: /Sound On|Muted/i })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Chime', exact: true })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Hindi', exact: true }).click();
    await drawer.getByRole('button', { name: 'EN + HI Voice', exact: true }).click();
  });
});
