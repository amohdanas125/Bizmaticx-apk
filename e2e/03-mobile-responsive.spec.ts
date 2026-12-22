import { expect, test } from '@playwright/test';
import { OWNER_EMAIL, OWNER_PASSWORD, loginViaUi } from './helpers';

test.describe('E2E: Mobile Viewport Usability (360x740)', () => {
  test.use({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });

  test('renders login, mobile menus, drawers, tab strips, and key portal screens cleanly without overflow', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'BizmaticX Portal' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Services & Pricing' })).toBeVisible();

    const loginOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(loginOverflow).toBe(false);

    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    // Quick Theme Popover opens inside viewport & displays newly added Coolors presets
    await page.getByRole('button', { name: 'Quick theme switcher' }).click();
    const themeDialog = page.getByRole('dialog', { name: 'Quick theme picker' });
    await expect(themeDialog).toBeVisible();
    await expect(themeDialog.getByRole('button', { name: 'Warm Linen & Oxford' })).toBeVisible();
    const themeBox = await themeDialog.boundingBox();
    expect(themeBox).not.toBeNull();
    expect(themeBox!.x).toBeGreaterThanOrEqual(0);
    expect(themeBox!.x + themeBox!.width).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');

    // Notifications Drawer opens cleanly within 360px viewport
    await page.getByRole('button', { name: 'Open notifications' }).click();
    const notifDialog = page.getByRole('dialog', { name: 'Notifications drawer' });
    await expect(notifDialog).toBeVisible();
    const notifBox = await notifDialog.boundingBox();
    expect(notifBox).not.toBeNull();
    expect(notifBox!.x + notifBox!.width).toBeLessThanOrEqual(360);
    await notifDialog.getByRole('button', { name: 'Close notifications' }).click();

    // Mobile hamburger toggle reveals nav drawer and navigates smoothly
    const menuToggle = page.getByRole('button', { name: 'Toggle menu' });
    await expect(menuToggle).toBeVisible();
    await menuToggle.click();
    await page.getByRole('link', { name: 'Reports & P&L' }).click();
    await page.waitForURL('**/admin/reports');
    await expect(page.getByText('Operating Profit (Received Basis)')).toBeVisible();

    // Check Operations & Reminders tab strips + all major mobile routes for zero horizontal overflow
    await page.goto('/operations');
    await page.getByRole('button', { name: 'Shoot Calendar' }).click();
    await page.goto('/admin/reminders');
    await page.getByRole('button', { name: /Message Templates/ }).click();

    for (const mobilePath of [
      '/dashboard',
      '/admin/clients',
      '/work',
      '/operations',
      '/files',
      '/admin/invoices',
      '/admin/payments',
      '/admin/reminders',
      '/admin/reports',
      '/admin/theme',
      '/policies',
    ]) {
      await page.goto(mobilePath);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(hasOverflow, `Horizontal overflow detected on ${mobilePath}`).toBe(false);
    }
  });
});
