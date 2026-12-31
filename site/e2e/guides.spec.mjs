import { expect, test } from '@playwright/test';

test('a reader opens a guide from the list', async ({ page }) => {
  await page.goto('/guides/');
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Check a pull request' })
    .click();
  await expect(page).toHaveURL(/\/guides\/check\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // From the guide's own Markdown. The site adds the title and version note.
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Run it' })).toBeVisible();
  await expect(main.getByText('scans your tests and fails only')).toBeVisible();
});
