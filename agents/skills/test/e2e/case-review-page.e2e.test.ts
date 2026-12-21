/**
 * The case-review page in a real Chromium (#1884 phase 3, criteria 13, 14, 15,
 * 19 and 21). happy-dom has no network, no layout and no closing tab, so these
 * are proven here. Runs only under `CANARY_CRY_E2E=1` (vitest.config.ts) with
 * `CRY_E2E_PROJECT` naming a directory whose node_modules holds
 * `@playwright/test` and its Chromium, as the browser-e2e workflow builds it.
 *
 * The site is built by the real CLI and served over http from this process,
 * which logs every path it serves: after the page has loaded, that log must
 * stay empty while a person writes, opens, edits, removes and downloads.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '../../claude-code/canary-barda/scripts/cli.mjs');
const FEED = path.join(
  HERE,
  '../fixtures/contracts/site.optional-fields.valid.json',
);
const CSV = path.join(HERE, '../fixtures/case-review-page.csv');
const PROJECT = process.env.CRY_E2E_PROJECT ?? '';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

let out = '';
let server: http.Server;
let base = '';
const served: string[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any;

/** Serves `out`, and logs every path asked for. */
function serve(root: string): Promise<string> {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    served.push(url.pathname);
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) return void res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory())
      file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
    ),
  );
}

beforeAll(async () => {
  const require = createRequire(path.join(PROJECT, 'noop.js'));
  expect(
    () => require.resolve('@playwright/test'),
    'CRY_E2E_PROJECT must name a directory with @playwright/test installed',
  ).not.toThrow();
  const root = path.join(process.cwd(), 'node_modules', '.case-review-e2e');
  fs.mkdirSync(root, { recursive: true });
  out = path.join(fs.mkdtempSync(path.join(root, 'r-')), 'site');
  const built = spawnSync(
    process.execPath,
    [CLI, '--feed', FEED, '--out', out, '--case-review'],
    { encoding: 'utf8', timeout: 20_000 },
  );
  expect(built.status, built.stderr).toBe(0);
  base = await serve(out);
  browser = await require('@playwright/test').chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  server?.close();
  if (out) fs.rmSync(path.dirname(out), { recursive: true, force: true });
});

/** A fresh 390px page on the review page, every font loaded, logs cleared. */
async function openReview() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests: string[] = [];
  const problems: string[] = [];
  page.on('pageerror', (e: Error) => problems.push(e.message));
  await page.goto(`${base}/case-review/`, { waitUntil: 'load' });
  // Strings, not functions: this suite's tsconfig has no DOM lib (#1201).
  await page.evaluate(
    'Promise.all([...document.fonts].map((f) => f.load())).then(() => document.fonts.ready)',
  );
  page.on('request', (r: { url: () => string }) => requests.push(r.url()));
  served.length = 0;
  return { page, requests, problems };
}

/** Keyboard only: focus a control and press a key, never a mouse click. */
async function press(locator: any, key = 'Enter') {
  await locator.focus();
  await locator.page().keyboard.press(key);
}

const form = (page: any) => page.locator('.case-form');
const notes = (page: any) => page.locator('.advice-notes');
const live = (page: any) => page.locator('.advice [role="status"]');

/** Types a case into the form and presses "Add case", by keyboard. */
async function writeCase(
  page: any,
  title: string,
  action: string,
  expected: string,
) {
  await form(page).getByLabel('Title', { exact: true }).focus();
  await page.keyboard.type(title);
  await press(form(page).getByRole('button', { name: 'Add step' }));
  await page.keyboard.type(action);
  await page.keyboard.press('Tab');
  await page.keyboard.type(expected);
  await press(form(page).getByRole('button', { name: 'Add case' }));
}

it('makes no request after load while a person uses every part (13, 15)', async () => {
  const { page, requests, problems } = await openReview();

  await writeCase(
    page,
    'Log in with a saved password',
    'Press Log in',
    'The account page opens.',
  );
  await expect(live(page).textContent()).resolves.toContain('1 case reviewed');

  const chooser = page.waitForEvent('filechooser');
  await press(page.locator('#case-file'), 'Space');
  await (await chooser).setFiles(CSV);
  await expect
    .poll(() => live(page).textContent())
    .toContain('13 cases reviewed');
  // The written case and the file's first case share a title.
  await expect(notes(page).textContent()).resolves.toContain('Same title as');

  const other = page.locator('input[name="case-layout"]:not(:checked)');
  await press(other, 'Space');
  await press(page.locator('input[name="case-layout"]:not(:checked)'), 'Space');

  await press(notes(page).locator('summary').first());
  expect(
    await notes(page)
      .locator('details')
      .first()
      .evaluate((d: { open: boolean }) => d.open),
  ).toBe(true);

  const written = page.locator('.written');
  await press(written.getByRole('button', { name: 'Edit' }).first());
  await page.keyboard.type(' again');
  await press(form(page).getByRole('button', { name: 'Add case' }));

  const saved = page.waitForEvent('download');
  await press(page.getByRole('link', { name: /Download 1 written case/ }));
  const download = await saved;
  expect(download.suggestedFilename()).toBe('cases.csv');
  expect(fs.readFileSync(await download.path(), 'utf8')).toContain(
    'Log in with a saved password again',
  );

  await press(written.getByRole('button', { name: 'Remove' }).first());

  // The page's own policy refuses a request its code might make.
  const tried = await page.evaluate(() =>
    fetch('/x').then(
      () => 'sent',
      () => 'refused',
    ),
  );
  expect(tried).toBe('refused');

  expect(requests.filter((u) => !u.startsWith('blob:'))).toEqual([]);
  expect(served).toEqual([]);
  expect(problems).toEqual([]);
  expect(
    await page.evaluate(
      '[document.cookie, localStorage.length, sessionStorage.length]',
    ),
  ).toEqual(['', 0, 0]);
  expect(
    await page.evaluate('document.documentElement.scrollWidth'),
  ).toBeLessThanOrEqual(390);
  await page.close();
});

it('shows case text as text, and runs none of it (14)', async () => {
  const { page } = await openReview();
  const title =
    '<img src=x onerror="window.ran=1"><script>window.ran=2</script>';
  await writeCase(page, title, 'Press Save', 'The change is saved.');
  await expect(page.locator('.written').textContent()).resolves.toContain(
    title,
  );
  expect(await page.evaluate('window.ran')).toBeUndefined();
  expect(await page.locator('main img').count()).toBe(0);
  expect(served).toEqual([]);
  await page.close();
});

it('does not scroll sideways at 390px, even for a long unbroken title (15)', async () => {
  const { page } = await openReview();
  await writeCase(page, 'x'.repeat(300), 'Press Save', 'The change is saved.');
  expect(
    await page.evaluate('document.documentElement.scrollWidth'),
  ).toBeLessThanOrEqual(390);
  await page.close();
});

it('shows a filler note on leaving the field, before "Add case" (19)', async () => {
  const { page } = await openReview();
  await form(page).getByLabel('Title', { exact: true }).focus();
  await page.keyboard.type('Change the display name');
  await press(form(page).getByRole('button', { name: 'Add step' }));
  await page.keyboard.type('Press Save');
  await page.keyboard.press('Tab');
  await page.keyboard.type('works as expected');
  await page.keyboard.press('Tab');
  await expect
    .poll(() => notes(page).textContent())
    .toContain("doesn't say what to look for");
  await page.close();
});

/** What leaving the page does: the dialog it raised, or none. */
async function leave(page: any): Promise<string> {
  const asked = new Promise<string>((resolve) =>
    page.on('dialog', async (d: any) => {
      resolve(d.type());
      await d.dismiss();
    }),
  );
  // Chromium under Playwright raises the prompt for leaving by navigation but
  // not for page.close({ runBeforeUnload }); both are the same handler.
  const gone = page.goto(`${base}/`).then(
    () => 'none',
    () => 'stayed',
  );
  return Promise.race([asked, gone]);
}

it('asks before leaving with cases not downloaded (21)', async () => {
  const { page } = await openReview();
  await writeCase(
    page,
    'Turn off email updates',
    'Press Save',
    'Updates stop.',
  );
  expect(await leave(page)).toBe('beforeunload');
  // Dismissed: the person stays, with the case still there.
  await expect(page.locator('.written').textContent()).resolves.toContain(
    'Turn off email updates',
  );
  await page.close();
});

it('lets the person leave once the cases are downloaded (21)', async () => {
  const { page } = await openReview();
  await writeCase(
    page,
    'Turn off email updates',
    'Press Save',
    'Updates stop.',
  );
  const saved = page.waitForEvent('download');
  await press(page.getByRole('link', { name: /Download 1 written case/ }));
  await saved;
  expect(await leave(page)).toBe('none');
  await page.close();
});
