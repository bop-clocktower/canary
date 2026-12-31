import { expect, test } from '@playwright/test';

test('a visitor lands on the home page and gets to the guides', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: /every coal mine/i }),
  ).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main' })
    .first()
    .getByRole('link', { name: 'Guides', exact: true })
    .click();
  await expect(page).toHaveURL(/\/guides\/$/);
  // A missing page keeps the address, so check what it shows too.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Guides' }),
  ).toBeVisible();
});

test('the install command can be copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#install');
  const copy = page
    .locator('#install')
    .getByRole('button', { name: /^Copy: / });
  const label = await copy.first().getAttribute('aria-label');
  await copy.first().click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(label.replace('Copy: ', ''));
});
