import { expect, test } from '@playwright/test';
import { OWNER_EMAIL, OWNER_PASSWORD, loginViaUi } from './helpers';

test.describe('E2E: Mobile Viewport Usability (390x844)', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('renders login, mobile hamburger drawer, and key portal screens cleanly without page overflow', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'BizmaticX Portal' })).toBeVisible();

    const loginOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(loginOverflow).toBe(false);

    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    // Mobile hamburger toggle reveals nav drawer and navigates smoothly
    const menuToggle = page.getByRole('button', { name: 'Toggle menu' });
    await expect(menuToggle).toBeVisible();
    await menuToggle.click();
    await page.getByRole('link', { name: 'Reports & P&L' }).click();
    await page.waitForURL('**/admin/reports');
    await expect(page.getByText('Operating Profit (Received Basis)')).toBeVisible();

    for (const mobilePath of ['/dashboard', '/admin/clients', '/work', '/files', '/admin/reports']) {
      await page.goto(mobilePath);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(hasOverflow, `Horizontal overflow detected on ${mobilePath}`).toBe(false);
    }
  });
});
