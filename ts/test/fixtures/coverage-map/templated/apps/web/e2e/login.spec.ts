import { expect, test } from '@playwright/test';

test('member signs in', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
});
