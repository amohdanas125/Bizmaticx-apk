import { expect, test } from '@playwright/test';
import { OWNER_EMAIL, OWNER_PASSWORD, loginViaUi } from './helpers';

test.describe('E2E: Neumorphism Theme Studio & Auto Contrast', () => {
  test('allows super_admin to switch dark/custom Neumorphism themes with persistent WCAG ink and reset cleanly', async ({
    page,
    browser,
  }) => {
    await loginViaUi(page, OWNER_EMAIL, OWNER_PASSWORD);

    await page.goto('/admin/theme');
    await expect(page.getByRole('heading', { name: 'Neumorphism Theme Studio' })).toBeVisible();

    // Select Dark Neumorphism preset & persist
    await page.getByRole('button', { name: /Obsidian Slate Indigo/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme-scheme', 'dark');

    await page.getByRole('button', { name: 'Save Theme Globally' }).click();
    await expect(
      page.getByText('Theme saved globally for all team members, clients, and login screens.'),
    ).toBeVisible();

    // Reload verifies SSR persistence without flicker
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme-scheme', 'dark');

    const bodyInkAfterReload = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--bmx-ink').trim(),
    );
    expect(bodyInkAfterReload.toUpperCase()).toBe('#F8FAFC');

    // Login screen must remain crisp pure white with visible wordmark & dark form ink even in dark theme
    const loginContext = await browser.newContext();
    const loginPage = await loginContext.newPage();
    await loginPage.goto('/login');
    const loginBg = await loginPage
      .locator('main[data-bmx-login="true"]')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(loginBg).toBe('rgb(255, 255, 255)');
    const logoLoaded = await loginPage
      .locator('img[src*="bx-wordmark.png"]')
      .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 100);
    expect(logoLoaded).toBe(true);
    await loginContext.close();

    // Verify bright accent flips button text to dark ink (#090D16)
    await page.locator('#theme-accent-hex').fill('#FACC15');
    const accentOnInk = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--bmx-on-accent').trim(),
    );
    expect(accentOnInk.toUpperCase()).toBe('#090D16');

    // Reset back to default Soft Pearl Indigo cleanly so workspace stays crisp light Neumorphism
    await page.getByRole('button', { name: 'Reset to Default' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme-scheme', 'light');
    await page.getByRole('button', { name: 'Save Theme Globally' }).click();
    await expect(
      page.getByText('Theme saved globally for all team members, clients, and login screens.'),
    ).toBeVisible();
  });
});
