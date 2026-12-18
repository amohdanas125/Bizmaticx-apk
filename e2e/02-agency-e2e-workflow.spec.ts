import { expect, test } from '@playwright/test';
import {
  MINIMAL_PNG,
  OWNER_EMAIL,
  OWNER_PASSWORD,
  loginTempPasswordViaUi,
  loginViaUi,
  logoutViaUi,
} from './helpers';

test.describe('E2E: Full Agency Workflow (Packages, Invoices, Payments, Expenses, Work/B2 & Reports)', () => {
  test('completes end-to-end client contract, billing, receipt upload, work approval, and P&L report flow', async ({
    page,
  }) => {
    // 1. Owner signs in and creates client + client user + manager user
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    await page.goto('/admin/clients');
    await page.locator('#c-biz').fill('E2E Dominate Fitness');
    await page.locator('#c-contact').fill('Rohan Sharma');
    await page.locator('#c-phone').fill('9822220001');
    await page.getByRole('button', { name: 'Create Client' }).click();
    await expect(page.getByText('E2E Dominate Fitness')).toBeVisible();

    await page.locator('#c-biz').fill('E2E Other Tenant');
    await page.locator('#c-contact').fill('Vikram Rao');
    await page.locator('#c-phone').fill('9822220002');
    await page.getByRole('button', { name: 'Create Client' }).click();
    await expect(page.getByText('E2E Other Tenant')).toBeVisible();

    await page.goto('/admin/users');
    await page.locator('#u-name').fill('Rohan Portal');
    await page.locator('#u-username').fill('e2e_client_rohan');
    await page.locator('#u-role').selectOption('client');
    const clientOption = page
      .locator('#u-client-id option', { hasText: 'E2E Dominate Fitness' })
      .first();
    const clientId = (await clientOption.getAttribute('value'))!;
    await page.locator('#u-client-id').selectOption(clientId);
    await page.locator('#u-pass').fill('RohanTemp!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@e2e_client_rohan')).toBeVisible();

    await page.locator('#u-name').fill('Vikram Other');
    await page.locator('#u-username').fill('e2e_other_user');
    await page.locator('#u-role').selectOption('client');
    const otherOption = page
      .locator('#u-client-id option', { hasText: 'E2E Other Tenant' })
      .first();
    const otherId = (await otherOption.getAttribute('value'))!;
    await page.locator('#u-client-id').selectOption(otherId);
    await page.locator('#u-pass').fill('OtherTemp!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@e2e_other_user')).toBeVisible();

    // 2. Owner opens E2E Dominate Fitness and assigns Dominate template (INR 29,999 incl. 5k Meta Ads)
    await page.goto(`/admin/clients/${clientId}`);
    const dominateOption = page.locator('#ct-tpl option', { hasText: 'Dominate' }).first();
    const dominateId = (await dominateOption.getAttribute('value'))!;
    await page.locator('#ct-tpl').selectOption(dominateId);
    await page.getByRole('button', { name: 'Assign & Activate Contract' }).click();
    await expect(page.getByText('Package contract assigned and activated.')).toBeVisible();

    // 3. Owner creates sequential Non-GST invoice linked to Dominate contract and checks PDF
    await page.goto('/admin/invoices');
    await page.locator('#inv-client').selectOption(clientId);
    const contractOpt = page.locator('#inv-contract option', { hasText: 'Dominate' }).first();
    const contractId = (await contractOpt.getAttribute('value'))!;
    await page.locator('#inv-contract').selectOption(contractId);
    await page.getByRole('button', { name: 'Generate & Issue Invoice' }).click();
    await expect(page.getByText(/Invoice BMX-\d{4}-\d+ issued\./)).toBeVisible();

    const invPdfHref = await page
      .locator('a[href^="/api/invoices/"][href$="/pdf"]')
      .first()
      .getAttribute('href');
    expect(invPdfHref).toBeTruthy();
    const invPdfRes = await page.request.get(invPdfHref!);
    expect(invPdfRes.status()).toBe(200);
    expect(invPdfRes.headers()['content-type']).toContain('application/pdf');
    expect((await invPdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // 4. Owner records partial payment (INR 20,000) with real PNG proof upload & checks receipt PDF
    await page.goto('/admin/payments');
    await page.locator('#pay-client').selectOption(clientId);
    const openInvOpt = page.locator('#pay-inv option', { hasText: 'BMX-' }).first();
    const openInvId = (await openInvOpt.getAttribute('value'))!;
    await page.locator('#pay-inv').selectOption(openInvId);
    await page.locator('#pay-amt').fill('20000');
    await page.locator('#pay-ref').fill('E2E-UPI-2026-01');
    await page.locator('#pay-proof').setInputFiles({
      name: 'upi-proof.png',
      mimeType: 'image/png',
      buffer: MINIMAL_PNG,
    });
    await page.getByRole('button', { name: 'Record Payment' }).click();
    await expect(page.getByText('Payment recorded and client notification sent.')).toBeVisible();

    // 5. Owner records bundled Meta Ad spend (INR 5,000) and salary overhead (INR 4,000)
    await page.goto('/admin/expenses');
    await page.locator('#ex-cat').selectOption('advertising');
    await page.locator('#ex-scope').selectOption('client_included_ad_spend');
    await page.locator('#ex-amt').fill('5000');
    await page.locator('#ex-paid-to').fill('Meta Ads Client Page');
    await page.locator('#ex-client').selectOption(clientId);
    await page.locator('#ex-status').selectOption('paid');
    await page.getByRole('button', { name: 'Save Expense' }).click();
    await expect(page.getByText('Expense recorded.')).toBeVisible();

    await page.locator('#ex-cat').selectOption('salaries');
    await page.locator('#ex-scope').selectOption('company_overhead');
    await page.locator('#ex-amt').fill('4000');
    await page.locator('#ex-paid-to').fill('Editor Monthly Salary');
    await page.locator('#ex-client').selectOption('');
    await page.locator('#ex-status').selectOption('paid');
    await page.getByRole('button', { name: 'Save Expense' }).click();
    await expect(page.getByText('Expense recorded.')).toBeVisible();

    // 6. Owner creates Project & Reel work item on /work, moves to review, and uploads visible + internal files
    await page.goto('/work');
    await page.getByRole('button', { name: 'New Project' }).click();
    await page
      .locator('form')
      .filter({ hasText: 'Create Client Project' })
      .locator('select')
      .first()
      .selectOption(clientId);
    await page.getByPlaceholder('e.g. December Reels Campaign').fill('E2E December Campaign');
    await page.getByRole('button', { name: 'Save Project' }).click();
    await expect(page.getByRole('heading', { name: 'E2E December Campaign' })).toBeVisible();

    await page.getByRole('button', { name: 'New Work Item' }).click();
    await page.getByPlaceholder('e.g. Reel #1 — Offer Launch').fill('E2E Launch Reel #1');
    const projectOption = page
      .locator('form')
      .filter({ hasText: 'Create Deliverable / Work Item' })
      .locator('select')
      .first()
      .locator('option', { hasText: 'E2E December Campaign' })
      .first();
    const projectId = (await projectOption.getAttribute('value'))!;
    await page
      .locator('form')
      .filter({ hasText: 'Create Deliverable / Work Item' })
      .locator('select')
      .first()
      .selectOption(projectId);
    await page.getByRole('button', { name: 'Add Work Item' }).click();
    await expect(page.locator('tr', { hasText: 'E2E Launch Reel #1' })).toBeVisible();

    // Move stage to Ready for Review
    await page.getByLabel('Stage for E2E Launch Reel #1').selectOption('review');
    await expect(page.getByText('Updated "E2E Launch Reel #1" to Ready for Review.')).toBeVisible();

    // Upload 1 client_visible PNG + 1 internal_only PNG attached to E2E Launch Reel #1
    const uploadDrawerTrigger = page
      .locator('tr', { hasText: 'E2E Launch Reel #1' })
      .getByRole('button', { name: 'Upload' });
    await uploadDrawerTrigger.click();
    const uploadForm = page.locator('form').filter({ hasText: 'Upload File for E2E Launch Reel #1' });
    await uploadForm.locator('input[type="file"]').setInputFiles({
      name: 'reel-cut-v1.png',
      mimeType: 'image/png',
      buffer: MINIMAL_PNG,
    });
    await uploadForm.getByRole('button', { name: 'Upload File' }).click();
    await expect(page.getByText('Uploaded "reel-cut-v1.png" to Reels.')).toBeVisible();

    await uploadDrawerTrigger.click();
    const uploadFormInternal = page
      .locator('form')
      .filter({ hasText: 'Upload File for E2E Launch Reel #1' });
    await uploadFormInternal.locator('select').nth(1).selectOption('internal_only');
    await uploadFormInternal.locator('input[type="file"]').setInputFiles({
      name: 'internal-notes.png',
      mimeType: 'image/png',
      buffer: MINIMAL_PNG,
    });
    await uploadFormInternal.getByRole('button', { name: 'Upload File' }).click();
    await expect(page.getByText('Uploaded "internal-notes.png" to Reels.')).toBeVisible();

    // Capture internal file ID before logging out so we verify Client A receives 403 on direct link
    const internalDownloadHref = await page
      .locator('a', { hasText: 'internal-notes.png' })
      .first()
      .getAttribute('href');
    expect(internalDownloadHref).toBeTruthy();

    // 7. Client Rohan signs in -> resets temp password -> reviews work, requests changes, approves, checks PDF
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'e2e_client_rohan', 'RohanTemp!2026', 'RohanReady!2026');

    await page.goto('/my-work');
    await expect(page.getByRole('heading', { name: 'E2E Launch Reel #1' })).toBeVisible();
    await expect(page.getByText('Ready for Review').first()).toBeVisible();
    await expect(page.getByText('reel-cut-v1.png').first()).toBeVisible();
    // Internal file MUST be invisible in client UI and blocked with 403 on direct download
    await expect(page.getByText('internal-notes.png')).toHaveCount(0);
    const forbiddenInternalRes = await page.request.get(internalDownloadHref!);
    expect(forbiddenInternalRes.status()).toBe(403);

    const visibleDownloadHref = await page
      .locator('a', { hasText: 'reel-cut-v1.png' })
      .first()
      .getAttribute('href');
    const visibleRes = await page.request.get(visibleDownloadHref!);
    expect(visibleRes.status()).toBe(200);
    expect(visibleRes.headers()['content-type']).toContain('image/png');

    // Request changes -> revision counter increments to 1, then Approve!
    const workCard = page
      .locator('div.rounded-2xl')
      .filter({ has: page.getByRole('heading', { name: 'E2E Launch Reel #1' }) })
      .first();
    await workCard
      .getByPlaceholder('Add feedback, revision instructions, or approval note...')
      .fill('Brighten opening frame please');
    await workCard.getByRole('button', { name: 'Request Changes' }).click();
    await expect(workCard.getByText('Revisions: 1')).toBeVisible();

    await workCard.getByRole('button', { name: 'Approve' }).click();
    await expect(workCard.getByText('Approved on')).toBeVisible();

    // Client Monthly Report & PDF
    await page.goto('/my-reports');
    await expect(page.getByText('E2E Launch Reel #1').first()).toBeVisible();
    const clientPdfHref = await page
      .locator('a[href^="/api/client/reports/pdf"]')
      .first()
      .getAttribute('href');
    const clientPdfRes = await page.request.get(clientPdfHref!);
    expect(clientPdfRes.status()).toBe(200);
    expect((await clientPdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Client Paid Bills & Official PDF Archive + Receipt download verification
    await page.goto('/my-payments');
    await expect(page.getByRole('heading', { name: /Paid Bills & Official PDF Archive/i })).toBeVisible();
    const rohanPaidBillHref = await page
      .getByRole('link', { name: 'Paid Bill PDF' })
      .first()
      .getAttribute('href');
    expect(rohanPaidBillHref).toBeTruthy();
    const rohanPaidBillRes = await page.request.get(rohanPaidBillHref!);
    expect(rohanPaidBillRes.status()).toBe(200);
    expect(rohanPaidBillRes.headers()['content-type']).toContain('application/pdf');
    const paidBillBody = await rohanPaidBillRes.body();
    expect(paidBillBody.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(paidBillBody.includes('/Subtype /Image')).toBe(true);

    const previewRes = await page.request.get(`${rohanPaidBillHref!}?preview=1`);
    expect(previewRes.status()).toBe(200);
    expect(previewRes.headers()['content-disposition']).toContain('inline');

    const receiptHref = await page
      .getByRole('link', { name: 'Receipt PDF' })
      .first()
      .getAttribute('href');
    const receiptRes = await page.request.get(receiptHref!);
    expect(receiptRes.status()).toBe(200);
    expect((await receiptRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // 8. Cross-tenant verification: Other client Vikram gets 403 trying Client Rohan's visible file & paid bill PDF
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'e2e_other_user', 'OtherTemp!2026', 'OtherReady!2026');
    const crossTenantFileRes = await page.request.get(visibleDownloadHref!);
    expect(crossTenantFileRes.status()).toBe(403);
    const crossTenantBillRes = await page.request.get(rohanPaidBillHref!);
    expect(crossTenantBillRes.status()).toBe(403);

    // 9. Owner opens /admin/reports -> verifies metrics, exports CSV + PDF, verifies audit log
    await logoutViaUi(page);
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);
    await page.goto('/admin/reports');
    await expect(page.getByText('Operating Profit (Received Basis)')).toBeVisible();
    await expect(page.getByText('Cash-Flow View')).toBeVisible();
    await expect(page.getByText('E2E Dominate Fitness').first()).toBeVisible();

    const csvHref = await page.getByRole('link', { name: 'P&L CSV' }).getAttribute('href');
    const csvRes = await page.request.get(csvHref!);
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()['content-type']).toContain('text/csv');
    expect(await csvRes.text()).toContain('Estimated Operating Profit');

    const pdfHref = await page.getByRole('link', { name: 'P&L PDF' }).getAttribute('href');
    const pdfRes = await page.request.get(pdfHref!);
    expect(pdfRes.status()).toBe(200);
    expect((await pdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    await page.goto('/admin/audit-logs');
    await expect(page.getByText('report.exported').first()).toBeVisible();
  });
});
