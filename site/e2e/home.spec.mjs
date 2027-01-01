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

// The product pages and the guides build their heads in different places.
for (const path of ['/', '/guides/check/']) {
  test(`a shared link to ${path} shows a picture`, async ({ page }) => {
    await page.goto(path);
    const image = page.locator('meta[property="og:image"]');
    await expect(image).toHaveCount(1);
    // The address is the live site's. Ask this build for the same file.
    const { pathname } = new URL(await image.getAttribute('content'));
    const response = await page.request.get(pathname);
    expect(response.headers()['content-type']).toBe('image/jpeg');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
  });
}

test('the keyboard can skip the menu', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  // Past the menu: the next stop is a link or button in the page itself.
  await expect(page.locator('main :focus')).toHaveCount(1);
});
