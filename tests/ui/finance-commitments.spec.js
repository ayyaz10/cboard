import { test, expect } from '@playwright/test';

for (const width of [390, 1366]) {
  test('Financial Commitments explains the selected month and keeps the payment preview compact at ' + width + 'px', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width === 390, hasTouch: width === 390 });
    const page = await context.newPage();
    await page.goto('/cboard/tests/ui/fixtures/finance-commitments.html');

    await expect(page.locator('.f-commitment-metric').filter({ hasText: 'Monthly Credit Commitments' })).toContainText('0.00');
    await expect(page.getByText(/No installment is due in November 2026/)).toBeVisible();
    await expect(page.locator('.f-commitment-metric').filter({ hasText: 'Typical Monthly Credit Load' })).toContainText('10.00');
    await expect(page.locator('.f-commitment-metric').filter({ hasText: 'After Known Monthly Commitments' })).toContainText('585.40');
    await page.getByText('Calculation details').click();
    await expect(page.getByText('November salary')).toBeVisible();
    await expect(page.getByText('Rent')).toBeVisible();
    await page.getByRole('button', { name: /November salary/ }).click();
    await expect(page.getByRole('status')).toHaveText('Opened nov-income');

    await expect(page.getByRole('button', { name: 'View all (8)' })).toBeVisible();
    const upcomingPanel = page.getByRole('heading', { name: 'Upcoming Credit Purchase payments' }).locator('xpath=..');
    await expect(upcomingPanel.locator('.f-commitment-list li')).toHaveCount(6);
    await page.getByRole('button', { name: 'View all (8)' }).click();
    await expect(upcomingPanel.locator('.f-commitment-list.is-expanded li')).toHaveCount(8);
    await expect(upcomingPanel.locator(".f-commitment-list.is-expanded li small").first()).toContainText(/15.*2026/);
    await page.getByLabel('Reporting month').fill('2026-12');
    await expect(page.locator('.f-commitment-metric').filter({ hasText: 'Monthly Credit Commitments' })).toContainText('10.00');
    await expect(upcomingPanel.locator('.f-commitment-list.is-expanded li')).toHaveCount(8);
    await page.locator('.f-commitments-controls select').selectOption('projected');
    await expect(page.getByText('Income not configured')).toBeVisible();
    await page.getByRole('button', { name: 'Configure recurring income' }).click();
    await expect(page.getByRole('status')).toHaveText('Opened recurring-settings');

    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'midnight'; });
    const horizonBackground = await page.locator('.f-commitment-horizons > div').first().evaluate(element => getComputedStyle(element).backgroundColor);
    expect(horizonBackground).not.toBe('rgb(255, 255, 255)');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'matrix'; });
    const matrixBackground = await page.locator('.f-commitment-horizons > div').first().evaluate(element => getComputedStyle(element).backgroundColor);
    expect(matrixBackground).not.toBe('rgb(255, 255, 255)');
    await context.close();
  });
}
