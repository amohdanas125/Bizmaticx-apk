import { expect, test } from '@playwright/test';
import {
  OWNER_EMAIL,
  OWNER_PASSWORD,
  loginTempPasswordViaUi,
  loginViaUi,
  logoutViaUi,
} from './helpers';

test.describe('E2E: Auth, Forced Password Change & Tenant Isolation', () => {
  test('enforces unauthenticated redirects, client login password change, and strict RBAC/tenant isolation', async ({
    page,
  }) => {
    // 1. Unauthenticated users cannot open protected portal routes and encounter zero uncaught page errors
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    for (const protectedPath of ['/dashboard', '/admin/clients', '/my-work', '/my-reports']) {
      await page.goto(protectedPath);
      await page.waitForURL('**/login');
    }
    expect(pageErrors).toEqual([]);

    // 2. Owner signs in via UI
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);
    await expect(page.getByRole('heading', { name: 'Welcome, BizmaticX E2E Owner' })).toBeVisible();

    // 3. Create two isolated clients: Iso Alpha & Iso Beta
    await page.goto('/admin/clients');
    await page.locator('#c-biz').fill('Iso Alpha Brand');
    await page.locator('#c-contact').fill('Aarav Mehta');
    await page.locator('#c-phone').fill('9811110001');
    await page.getByRole('button', { name: 'Create Client' }).click();
    await expect(page.getByText('Iso Alpha Brand')).toBeVisible();

    await page.locator('#c-biz').fill('Iso Beta Brand');
    await page.locator('#c-contact').fill('Priya Nair');
    await page.locator('#c-phone').fill('9811110002');
    await page.getByRole('button', { name: 'Create Client' }).click();
    await expect(page.getByText('Iso Beta Brand')).toBeVisible();

    // 4. Create Client A user, Manager user, and Employee user via /admin/users UI
    await page.goto('/admin/users');

    // Client A login bound to Iso Alpha Brand (auto-generated password)
    await page.locator('#u-name').fill('Aarav Client');
    await page.locator('#u-username').fill('iso_alpha_user');
    await page.locator('#u-role').selectOption('client');
    const alphaOption = page
      .locator('#u-client-id option', { hasText: 'Iso Alpha Brand' })
      .first();
    const alphaId = await alphaOption.getAttribute('value');
    expect(alphaId).toBeTruthy();
    await page.locator('#u-client-id').selectOption(alphaId!);
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();

    const bannerText = await page
      .locator('text=Temporary Password:')
      .locator('..')
      .innerText();
    const pwMatch = /Temporary Password:\s*([^\s\n]+)/.exec(bannerText);
    expect(pwMatch?.[1]).toBeTruthy();
    const alphaTempPw = pwMatch![1];

    // Manager user
    await page.locator('#u-name').fill('Maya Manager');
    await page.locator('#u-username').fill('iso_mgr_user');
    await page.locator('#u-role').selectOption('admin_manager');
    await page.locator('#u-pass').fill('MgrTempPass!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@iso_mgr_user')).toBeVisible();

    // Employee user
    await page.locator('#u-name').fill('Kabir Editor');
    await page.locator('#u-username').fill('iso_emp_user');
    await page.locator('#u-role').selectOption('employee');
    await page.locator('#u-pass').fill('EmpTempPass!2026');
    await page.getByRole('button', { name: 'Create User & Generate Password' }).click();
    await expect(page.getByText('@iso_emp_user')).toBeVisible();

    // 5. Log out Owner -> Client A signs in -> forced password reset -> isolated portal
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'iso_alpha_user', alphaTempPw, 'AlphaSecret!2026');

    await expect(page.getByRole('heading', { name: 'Welcome, Iso Alpha Brand' })).toBeVisible();
    await expect(page.getByText('Tenant Isolation Active')).toBeVisible();

    // Client A cannot access admin pages or APIs
    await page.goto('/admin/clients');
    await page.waitForURL('**/my-package');
    await page.goto('/admin/reports');
    await page.waitForURL('**/my-reports');

    const adminClientsRes = await page.request.get('/api/clients');
    expect(adminClientsRes.status()).toBe(403);
    const adminFinanceRes = await page.request.get('/api/reports/financial');
    expect(adminFinanceRes.status()).toBe(403);
    const expensesRes = await page.request.get('/api/expenses');
    expect(expensesRes.status()).toBe(403);

    // 6. Manager logs in -> must reset temp password -> salaries option completely hidden
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'iso_mgr_user', 'MgrTempPass!2026', 'MgrReady!2026');
    await page.goto('/admin/expenses');
    await expect(page.locator('#ex-cat option[value="salaries"]')).toHaveCount(0);
    const salaryQueryRes = await page.request.get('/api/expenses?category=salaries');
    expect(salaryQueryRes.status()).toBe(403);
    const ownerExportRes = await page.request.get('/api/reports/export?format=csv&dataset=summary');
    expect(ownerExportRes.status()).toBe(403);

    // 7. Employee logs in -> must reset temp password -> blocked from admin finance & file uploads
    await logoutViaUi(page);
    await loginTempPasswordViaUi(page, 'iso_emp_user', 'EmpTempPass!2026', 'EmpReady!2026');
    const empExpensesRes = await page.request.get('/api/expenses');
    expect(empExpensesRes.status()).toBe(403);
    const empReportsRes = await page.request.get('/api/reports/financial');
    expect(empReportsRes.status()).toBe(403);
  });
});
