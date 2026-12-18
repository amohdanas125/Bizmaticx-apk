import { expect, type Page } from '@playwright/test';

export const OWNER_EMAIL = 'owner@bizmaticx.com';
export const OWNER_PASSWORD = 'OwnerPassword!2026';

// Valid 1x1 transparent PNG buffer (magic bytes verified server-side)
export const MINIMAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

export async function loginViaUi(page: Page, identifier: string, password: string) {
  await page.goto('/login');
  await page.locator('#identifier').fill(identifier);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL('**/dashboard');
}

export async function loginTempPasswordViaUi(
  page: Page,
  identifier: string,
  tempPassword: string,
  newPassword: string,
) {
  await page.goto('/login');
  await page.locator('#identifier').fill(identifier);
  await page.locator('#password').fill(tempPassword);
  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(page.getByText('First-login security: set your personal password')).toBeVisible();
  await page.locator('#newPassword').fill(newPassword);
  await page.locator('#confirmPassword').fill(newPassword);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/dashboard');
}

export async function logoutViaUi(page: Page) {
  const desktopSignOut = page.getByRole('button', { name: 'Sign Out' }).first();
  if (!(await desktopSignOut.isVisible())) {
    await page.getByRole('button', { name: 'Toggle menu' }).click();
  }
  await desktopSignOut.click();
  await page.waitForURL('**/login');
}
