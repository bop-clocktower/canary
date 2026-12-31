import { expect, test } from '@playwright/test';

test('a visitor opens the demo report and sees its results', async ({
  page,
}) => {
  await page.goto('/reports/');
  await page
    .getByRole('link', { name: 'See the report for Demo shop' })
    .click();
  await expect(page).toHaveURL(/\/reports\/demo\/$/);

  // The page is empty until its script has loaded the data.
  const runs = page.getByRole('region', { name: 'Runs of orders' });
  await expect(runs.getByRole('row').nth(1)).toBeVisible();
  await expect(page.getByText('could not be loaded')).toHaveCount(0);
});
