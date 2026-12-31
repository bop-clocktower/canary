/**
 * `canary verify --list` end to end (proof-first slice 4, phase 1): which
 * critical journeys a change needs proved, and what a PR can't change about
 * that answer.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { useQuietFixtureGit } from './git-fixture-testkit.js';

useQuietFixtureGit();

const CONFIG = '.canary/coverage.json';
const TEMPLATE = '.canary/coverage-templates/acme/shop.json';

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

function git(...args: string[]): string {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  return execFileSync('git', ['-C', root, ...id, ...args], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function put(path: string, body: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}

const putJson = (path: string, body: unknown): void =>
  put(path, JSON.stringify(body));

function commit(): void {
  git('add', '-A');
  git('commit', '-qm', 'work');
}

interface JourneyIn {
  id: string;
  critical?: unknown;
  paths?: string[];
  deployables?: string[];
}

const CHECKOUT: JourneyIn = {
  id: 'checkout',
  critical: true,
  paths: ['src/checkout/**', 'e2e/checkout/**'],
};
const SIGN_IN: JourneyIn = {
  id: 'sign-in',
  critical: true,
  paths: ['src/sign-in/**', 'e2e/sign-in/**'],
};
const SETTINGS_PAGE: JourneyIn = { id: 'settings', paths: ['src/settings/**'] };
const JOURNEYS = [CHECKOUT, SIGN_IN, SETTINGS_PAGE];

/** The command leaves a file behind, so a test can see that it ran. */
const VERIFY = {
  command: ['node', '-e', "require('fs').writeFileSync('ran.txt', '')"],
  report: 'results.json',
  ranAgainst: 'live',
  env: ['E2E_USER'],
  minutes: 5,
  unrelated: ['docs/**'],
};

/** The coverage config; `over` replaces top-level fields. */
function config(over: Record<string, unknown> = {}): void {
  putJson(CONFIG, {
    schema: 'canary.coverage-config/1',
    journeys: JOURNEYS,
    verify: VERIFY,
    ...over,
  });
}

const E2E =
  "import { test, expect } from '@playwright/test';\n" +
  "test('works', async ({ page }) => {\n" +
  "  await page.goto('/');\n" +
  "  await expect(page).toHaveTitle('Shop');\n" +
  '});\n';

function template(ids: string[]): void {
  putJson(TEMPLATE, {
    schema: 'canary.coverage-template/1',
    id: 'acme:shop',
    match: {},
    journeys: ids.map((id) => ({ id, name: id, ui: true })),
  });
}

function files(): void {
  put('src/checkout/cart.ts', 'export const cart = 1;\n');
  put('src/sign-in/form.ts', 'export const form = 1;\n');
  put('src/settings/page.ts', 'export const page = 1;\n');
  put('src/http.ts', 'export const http = 1;\n');
  put('docs/a.md', 'a\n');
  put('e2e/checkout/pay.spec.ts', E2E);
  put('e2e/sign-in/login.spec.ts', E2E);
}

/** An app whose tests no journey path names. */
function shopApp(): void {
  putJson('apps/shop/package.json', {
    name: 'shop',
    dependencies: { next: '15.0.0' },
  });
  put('apps/shop/next.config.js', 'module.exports = {};\n');
  put('apps/shop/e2e/buy.spec.ts', E2E);
}
const SHOP = { id: 'shop', critical: true, deployables: ['apps/shop'] };

/** `main` holds the config and the app; the work happens on `pr`. */
function repo(over: Record<string, unknown> = {}, setup = () => {}): void {
  git('init', '-q', '-b', 'main');
  files();
  config(over);
  setup();
  commit();
  git('checkout', '-qb', 'pr');
}

const verify = (...args: string[]) =>
  invokeCanary(['verify', ...args], { cwd: root });

interface Row {
  id: string;
  needed: boolean;
  why: string;
  files: string[];
  tests: string[];
}

interface Payload {
  status: string;
  reason?: string;
  journeys: Row[];
  changedFields: { field: string; journey?: string; used: string }[];
  settings: Record<string, unknown>;
}

async function listed(
  args: string[] = ['--base', 'main'],
  code = 0,
): Promise<Payload> {
  const res = await verify('--list', '--json', ...args);
  expect(res.code, res.stderr + res.stdout).toBe(code);
  return JSON.parse(res.stdout) as Payload;
}

const needed = (p: Payload): string[] =>
  p.journeys.filter((j) => j.needed).map((j) => j.id);

const row = (p: Payload, id: string): Row => {
  const found = p.journeys.find((j) => j.id === id);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};

describe('verify --list without a base', () => {
  it('lists every critical journey with its tests, and starts nothing', async () => {
    repo();
    const res = await verify('--list');
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('checkout');
    expect(res.stdout).toContain('e2e/checkout/pay.spec.ts');
    expect(res.stdout).toContain('sign-in');
    expect(res.stdout).not.toContain('settings');
    expect(res.stdout).toContain('Nothing was run');
    expect(existsSync(join(root, 'ran.txt'))).toBe(false);
  });

  it('works outside a git checkout', async () => {
    files();
    config();
    expect(needed(await listed([]))).toEqual(['checkout', 'sign-in']);
  });

  it('exits 3 and says so when no journey is critical', async () => {
    repo({ journeys: [SETTINGS_PAGE] });
    const res = await verify('--list');
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('No journey is marked critical');
  });

  it('exits 3 when there is no config', async () => {
    const res = await verify('--list');
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('No journey is marked critical');
  });

  it('says when a journey has no test to run', async () => {
    repo({ journeys: [CHECKOUT, { ...SIGN_IN, paths: ['src/sign-in/**'] }] });
    const res = await verify('--list');
    expect(res.code).toBe(0);
    expect(res.stdout).toMatch(/sign-in[\s\S]*no test to run/);
  });

  it('leaves unit tests out', async () => {
    repo();
    put(
      'src/checkout/cart.test.ts',
      "import { it, expect } from 'vitest';\nit('a', () => expect(1).toBe(1));\n",
    );
    const p = await listed([]);
    expect(row(p, 'checkout').tests).toEqual(['e2e/checkout/pay.spec.ts']);
  });

  it('places a test by its deployable when no path names it', async () => {
    repo({ journeys: [SHOP] }, shopApp);
    const p = await listed([]);
    expect(row(p, 'shop').tests).toEqual(['apps/shop/e2e/buy.spec.ts']);
  });
});

describe('verify usage and config errors', () => {
  const withVerify = (over: Record<string, unknown>) => ({
    verify: { ...VERIFY, ...over },
  });
  const bad: [string, Record<string, unknown>, string][] = [
    ['no verify block', { verify: undefined }, '"verify"'],
    ['a verify block that is a list', { verify: [] }, '"verify"'],
    ['no command', withVerify({ command: undefined }), 'verify.command'],
    ['an empty command', withVerify({ command: [] }), 'verify.command'],
    [
      'a command that is one string',
      withVerify({ command: 'npx playwright test' }),
      'verify.command',
    ],
    ['no report', withVerify({ report: undefined }), 'verify.report'],
    ['zero minutes', withVerify({ minutes: 0 }), 'verify.minutes'],
    ['minutes as text', withVerify({ minutes: '5' }), 'verify.minutes'],
    ['an unknown label', withVerify({ ranAgainst: 'prod' }), 'ranAgainst'],
    [
      'an unsupported glob',
      withVerify({ unrelated: ['docs/[ab]'] }),
      'verify.unrelated',
    ],
    [
      'critical as text',
      { journeys: [{ ...CHECKOUT, critical: 'yes' }] },
      '"critical"',
    ],
    [
      'a journey path that names a directory',
      { journeys: [{ ...CHECKOUT, paths: ['src/checkout'] }] },
      'src/checkout',
    ],
  ];
  it.each(bad)('exits 2 on %s', async (_name, over, named) => {
    repo(over);
    const res = await verify('--list');
    expect(res.code, res.stdout).toBe(2);
    expect(res.stderr).toContain(named);
  });

  it('exits 2 on a value in env without printing it', async () => {
    repo(withVerify({ env: ['E2E_PASSWORD=example-value'] }));
    const res = await verify('--list');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('verify.env[0]');
    expect(res.stderr + res.stdout).not.toContain('example-value');
  });

  it('exits 2 on a journey that is critical and not applicable', async () => {
    repo(
      {
        extends: ['acme:shop'],
        journeys: [{ id: 'buy', critical: true }],
        notApplicable: [{ journey: 'buy', reason: 'gone', issue: '#1' }],
      },
      () => template(['buy']),
    );
    const res = await verify('--list');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('"buy"');
  });

  it('exits 2 on a template it extends that cannot be read', async () => {
    repo({ extends: ['acme:shop'] }, () =>
      putJson(TEMPLATE, {
        schema: 'canary.coverage-template/1',
        id: 'acme:other',
      }),
    );
    const res = await verify('--list');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('"id" must be "acme:shop"');
    expect(res.stderr).not.toContain('not found');
  });

  it('exits 2 on a config that is not JSON', async () => {
    repo();
    put(CONFIG, '{');
    expect((await verify('--list')).code).toBe(2);
    expect((await verify('--list', '--base', 'main')).code).toBe(2);
  });

  it.each([[''], ['-x']])('exits 2 on --base "%s"', async (ref) => {
    repo();
    expect((await verify('--list', `--base=${ref}`)).code).toBe(2);
  });

  it('runs the command only without --list', async () => {
    repo();
    config({ verify: { ...VERIFY, env: [] } });
    await verify('--list');
    expect(existsSync(join(root, 'ran.txt'))).toBe(false);
    await verify();
    expect(existsSync(join(root, 'ran.txt'))).toBe(true);
  });
});

describe('verify --list --base: which journeys a change needs', () => {
  it('needs only the journey whose paths changed', async () => {
    repo();
    put('src/checkout/cart.ts', 'export const cart = 2;\n');
    commit();
    const p = await listed();
    expect(needed(p)).toEqual(['checkout']);
    expect(row(p, 'checkout')).toMatchObject({
      why: 'changed',
      files: ['src/checkout/cart.ts'],
    });
    expect(row(p, 'sign-in').why).toBe('not-affected');
    const { stdout } = await verify('--list', '--base', 'main');
    expect(stdout).toContain('Why: changed: src/checkout/cart.ts');
  });

  it('needs all of them when a file belongs to no journey, and names it', async () => {
    repo();
    put('src/checkout/cart.ts', 'export const cart = 2;\n');
    put('src/http.ts', 'export const http = 2;\n');
    commit();
    expect(needed(await listed())).toEqual(['checkout', 'sign-in']);
    const res = await verify('--list', '--base', 'main');
    expect(res.stdout).toContain('src/http.ts belongs to no journey');
  });

  it('says not needed, never passed, when only unrelated files changed', async () => {
    repo();
    put('docs/a.md', 'b\n');
    commit();
    const res = await verify('--list', '--base', 'main');
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Not needed for this change');
    expect(res.stdout).toContain('checkout');
    expect(res.stdout).not.toMatch(/pass|proved/i);
    expect((await listed()).status).toBe('not-needed');
  });

  it('needs nothing for a file of a journey that is not critical', async () => {
    repo();
    put('src/settings/page.ts', 'export const page = 2;\n');
    commit();
    expect(needed(await listed())).toEqual([]);
  });

  it('counts an uncommitted change and a deleted file', async () => {
    repo();
    rmSync(join(root, 'src/sign-in/form.ts'));
    expect(needed(await listed())).toEqual(['sign-in']);
  });

  it('counts both names of a moved file', async () => {
    repo();
    renameSync(
      join(root, 'src/checkout/cart.ts'),
      join(root, 'src/sign-in/cart.ts'),
    );
    commit();
    expect(needed(await listed())).toEqual(['checkout', 'sign-in']);
  });

  it.each([['package-lock.json'], ['playwright.config.ts'], [CONFIG]])(
    'needs all of them when %s changed, even if it is called unrelated',
    async (file) => {
      const all = { ...VERIFY, unrelated: ['**'] };
      repo({ verify: all });
      if (file === CONFIG) config({ verify: all, noUi: [] });
      else put(file, '{}\n');
      commit();
      const p = await listed();
      expect(needed(p)).toEqual(['checkout', 'sign-in']);
      expect(row(p, 'checkout')).toMatchObject({ why: 'setup', files: [file] });
    },
  );

  it('always needs a critical journey with no paths', async () => {
    repo({ journeys: [CHECKOUT, { id: 'search', critical: true }] });
    put('docs/a.md', 'b\n');
    commit();
    const p = await listed();
    expect(needed(p)).toEqual(['search']);
    expect(row(p, 'search').why).toBe('no-paths');
    const { stdout } = await verify('--list', '--base', 'main');
    expect(stdout).toContain('Why: it has no "paths"');
  });

  it('does not let the paths of a journey left out claim a file', async () => {
    repo(
      {
        extends: ['acme:shop'],
        journeys: [CHECKOUT, { id: 'buy', paths: ['src/http.ts'] }],
        notApplicable: [{ journey: 'buy', reason: 'gone', issue: '#1' }],
      },
      () => template(['buy']),
    );
    put('src/http.ts', 'export const http = 2;\n');
    commit();
    expect(row(await listed(), 'checkout')).toMatchObject({
      why: 'unclaimed',
      files: ['src/http.ts'],
    });
  });

  it('ignores what landed on main after the branch left it', async () => {
    repo();
    git('checkout', '-q', 'main');
    put('src/http.ts', 'export const http = 3;\n');
    commit();
    git('checkout', '-q', 'pr');
    put('src/checkout/cart.ts', 'export const cart = 2;\n');
    commit();
    expect(needed(await listed())).toEqual(['checkout']);
  });

  it('reads a config below the top of the checkout', async () => {
    const top = root;
    git('init', '-q', '-b', 'main');
    put('other/x.ts', 'x\n');
    root = join(top, 'apps/web');
    files();
    // A glob is about files under the config's folder, never one outside it.
    config({ verify: { ...VERIFY, unrelated: ['**/*.ts'] } });
    commit();
    git('checkout', '-qb', 'pr');
    try {
      put('src/checkout/cart.ts', 'export const cart = 2;\n');
      expect(needed(await listed())).toEqual(['checkout']);
      writeFileSync(join(top, 'other/x.ts'), 'y\n');
      const p = await listed();
      expect(needed(p)).toEqual(['checkout', 'sign-in']);
      expect(row(p, 'checkout').files).toEqual(['../../other/x.ts']);
    } finally {
      root = top;
    }
  });
});

describe('verify --list --base: a submodule the change moved', () => {
  /** Points `libs/pay` at another commit, the way git records a submodule. */
  function pin(commitId: string): void {
    mkdirSync(join(root, 'libs/pay'), { recursive: true });
    const entry = `160000,${commitId.repeat(40)},libs/pay`;
    git('update-index', '--add', '--cacheinfo', entry);
    git('commit', '-qm', 'pin');
  }

  function withSubmodule(paths: string[], unrelated: string[]): void {
    repo(
      {
        journeys: [{ ...CHECKOUT, paths }, SIGN_IN],
        verify: { ...VERIFY, unrelated },
      },
      () =>
        put(
          '.gitmodules',
          '[submodule "pay"]\n\tpath = libs/pay\n\turl = ./pay\n\tignore = all\n',
        ),
    );
    git('checkout', '-q', 'main');
    pin('a');
    git('checkout', '-q', '-B', 'pr');
    pin('b');
  }

  it.each([['libs/pay/**'], ['libs/pay/src/**'], ['libs/*/src/**']])(
    'needs a journey with the path %s, though git is told to ignore it',
    async (path) => {
      withSubmodule([path], ['libs/**']);
      const p = await listed();
      expect(needed(p)).toEqual(['checkout']);
      expect(row(p, 'checkout').files).toEqual(['libs/pay/']);
    },
  );

  it('does not need a journey the submodule has no part in', async () => {
    withSubmodule(['src/checkout/**'], ['libs/**']);
    expect(needed(await listed())).toEqual([]);
  });

  it('needs all of them when only part of it is called unrelated', async () => {
    withSubmodule(['src/checkout/**'], ['libs/pay/docs/**', 'libs/pay/*.md']);
    const p = await listed();
    expect(needed(p)).toEqual(['checkout', 'sign-in']);
    expect(row(p, 'checkout').why).toBe('unclaimed');
  });
});

describe('verify --list --base: what a PR cannot lower', () => {
  const lowered: [string, JourneyIn[]][] = [
    ['removes a critical journey', [SIGN_IN]],
    ['unmarks it', [{ ...CHECKOUT, critical: false }, SIGN_IN]],
    ['narrows its paths', [{ ...CHECKOUT, paths: ['nowhere/**'] }, SIGN_IN]],
  ];

  it.each(lowered)('still needs it when a PR %s', async (_name, journeys) => {
    repo();
    config({ journeys });
    commit();
    const p = await listed();
    expect(needed(p)).toEqual(['checkout', 'sign-in']);
    expect(row(p, 'checkout').tests).toEqual(['e2e/checkout/pay.spec.ts']);
    expect(p.changedFields).toContainEqual(
      expect.objectContaining({ journey: 'checkout' }),
    );
  });

  it.each(lowered)(
    'holds in the file journeys points to when a PR %s',
    async (_name, journeys) => {
      const from = { journeys: { from: './qa/journeys.json' } };
      repo(from, () => putJson('qa/journeys.json', JOURNEYS));
      putJson('qa/journeys.json', journeys);
      commit();
      const p = await listed();
      expect(needed(p)).toEqual(['checkout', 'sign-in']);
      expect(row(p, 'checkout')).toMatchObject({
        why: 'setup',
        files: ['qa/journeys.json'],
      });
    },
  );

  it('does not use a new notApplicable or a changed template', async () => {
    const buy = { id: 'buy', critical: true, paths: ['src/checkout/**'] };
    repo({ extends: ['acme:shop'], journeys: [buy] }, () =>
      template(['buy', 'browse']),
    );
    config({
      extends: ['acme:shop'],
      journeys: [],
      notApplicable: [{ journey: 'buy', reason: 'no', issue: '#1' }],
    });
    commit();
    expect(needed(await listed())).toEqual(['buy']);

    config({ journeys: [] });
    rmSync(join(root, TEMPLATE));
    commit();
    expect(needed(await listed())).toEqual(['buy']);
  });

  it('needs all of them when only an extended template changed', async () => {
    repo({ extends: ['acme:shop'] }, () => template(['buy']));
    template(['buy', 'browse']);
    commit();
    const p = await listed();
    expect(needed(p)).toEqual(['checkout', 'sign-in']);
    expect(row(p, 'checkout')).toMatchObject({
      why: 'setup',
      files: [TEMPLATE],
    });
  });

  it('keeps base minutes and unrelated, and the weaker label', async () => {
    repo({ verify: { ...VERIFY, ranAgainst: 'mocked' } });
    config({
      verify: {
        ...VERIFY,
        ranAgainst: 'live',
        minutes: 600,
        unrelated: ['**'],
        env: ['E2E_TOKEN'],
      },
    });
    commit();
    expect((await listed()).settings).toMatchObject({
      ranAgainst: 'mocked',
      minutes: 5,
      unrelated: ['docs/**'],
      env: ['E2E_USER', 'E2E_TOKEN'],
    });
  });

  it('does not take a label the base never gave', async () => {
    repo({ verify: { ...VERIFY, ranAgainst: undefined } });
    config();
    commit();
    expect((await listed()).settings.ranAgainst).toBeNull();
  });

  it('lets a PR move its tests, and says the command and report changed', async () => {
    repo();
    mkdirSync(join(root, 'tests'));
    renameSync(join(root, 'e2e/checkout'), join(root, 'tests/pay'));
    config({
      journeys: [
        { ...CHECKOUT, paths: ['src/checkout/**', 'tests/pay/**'] },
        SIGN_IN,
        SETTINGS_PAGE,
      ],
      verify: { ...VERIFY, command: ['make', 'e2e'], report: 'out.json' },
    });
    commit();
    const p = await listed();
    expect(row(p, 'checkout').tests).toEqual(['tests/pay/pay.spec.ts']);
    expect(p.settings).toMatchObject({
      command: ['make', 'e2e'],
      report: 'out.json',
    });
    const res = await verify('--list', '--base', 'main');
    expect(res.stdout).toMatch(/verify\.command.*this PR/);
    expect(res.stdout).toMatch(/verify\.report.*this PR/);
    expect(res.stdout).toMatch(/checkout: paths/);
  });

  it('keeps the tests of a critical journey when a PR claims them for another', async () => {
    repo({ journeys: [SHOP, SIGN_IN] }, shopApp);
    const paths = [...SIGN_IN.paths!, 'apps/shop/e2e/**'];
    config({ journeys: [SHOP, { ...SIGN_IN, paths }] });
    commit();
    const p = await listed();
    const test = 'apps/shop/e2e/buy.spec.ts';
    expect(row(p, 'shop').tests).toEqual([test]);
    expect(row(p, 'sign-in').tests).toContain(test);
  });

  it('names every setting it changed, and whose version is used', async () => {
    repo();
    config({
      verify: {
        command: ['make'],
        report: 'out.json',
        ranAgainst: 'mocked',
        env: [],
        minutes: 6,
        unrelated: [],
      },
    });
    commit();
    expect((await listed()).changedFields).toEqual([
      { field: 'verify.command', used: 'pr' },
      { field: 'verify.report', used: 'pr' },
      { field: 'verify.ranAgainst', used: 'weaker' },
      { field: 'verify.env', used: 'both' },
      { field: 'verify.minutes', used: 'base' },
      { field: 'verify.unrelated', used: 'base' },
    ]);
  });

  it('names the paths of a journey the PR leaves out', async () => {
    const shop = {
      extends: ['acme:shop'],
      journeys: [CHECKOUT, { id: 'buy', paths: ['src/http.ts'] }],
    };
    repo(shop, () => template(['buy']));
    const gone = { journey: 'buy', reason: 'gone', issue: '#1' };
    config({ ...shop, notApplicable: [gone] });
    commit();
    expect((await listed()).changedFields).toEqual([
      { field: 'paths', journey: 'buy', used: 'base' },
    ]);
  });

  it('names changed paths of a journey that is not critical', async () => {
    repo();
    const wider = { ...SETTINGS_PAGE, paths: ['**'] };
    const added = { id: 'new', paths: ['src/new/**'] };
    config({ journeys: [CHECKOUT, SIGN_IN, wider, added] });
    commit();
    expect((await listed()).changedFields).toEqual([
      { field: 'paths', journey: 'settings', used: 'base' },
      { field: 'paths', journey: 'new', used: 'base' },
    ]);
  });
});

describe('verify --list --base: a base that gives no answer', () => {
  async function abstains(said: string, base = 'main'): Promise<void> {
    const res = await verify('--list', '--base', base);
    expect(res.code, res.stderr + res.stdout).toBe(3);
    expect(res.stdout).toContain(said);
    const p = await listed(['--base', base], 3);
    expect(p.status).toBe('could-not-check');
  }

  it('exits 3 when the commit is not in the checkout', async () => {
    repo();
    await abstains('not in this checkout', 'nope');
  });

  it('exits 3 outside a git checkout', async () => {
    files();
    config();
    await abstains('not a git checkout');
  });

  it('exits 3 when the base has no critical journey', async () => {
    repo({ journeys: [SETTINGS_PAGE] });
    config();
    commit();
    await abstains('critical');
  });

  it('exits 3 when the base has no verify block', async () => {
    repo({ verify: undefined });
    config();
    commit();
    await abstains('"verify"');
  });

  it('exits 3 when the base config is not valid', async () => {
    repo({ verify: { ...VERIFY, minutes: -1 } });
    config();
    commit();
    await abstains('verify.minutes');
  });

  it('exits 3 when the base config is a link, which git stores as a path', async () => {
    git('init', '-q', '-b', 'main');
    files();
    config();
    renameSync(join(root, CONFIG), join(root, 'real.json'));
    symlinkSync('../real.json', join(root, CONFIG));
    commit();
    git('checkout', '-qb', 'pr');
    await abstains('not a JSON object');
  });

  it('exits 3 and says so when the base has no config', async () => {
    git('init', '-q', '-b', 'main');
    files();
    commit();
    git('checkout', '-qb', 'pr');
    config();
    commit();
    await abstains('has no .canary/coverage.json that can be read');
  });

  it('says the same when a partial clone left the base config out', async () => {
    repo();
    config({ noUi: [] });
    commit();
    git('config', 'uploadpack.allowFilter', 'true');
    const from = root;
    root = mkTmp();
    try {
      const url = `file://${from}`;
      git('clone', '-q', '--filter=blob:none', '-b', 'pr', url, '.');
      await abstains(
        'has no .canary/coverage.json that can be read',
        'origin/main',
      );
    } finally {
      rmTmp(root);
      root = from;
    }
  });

  it('exits 2 when the PR names a deployable that is not there', async () => {
    repo();
    config({
      journeys: [{ ...CHECKOUT, deployables: ['apps/gone'] }, SIGN_IN],
    });
    commit();
    const res = await verify('--list', '--base', 'main');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('apps/gone');
  });

  it('exits 2 when the PR drops the verify block the base has', async () => {
    repo();
    config({ verify: undefined });
    commit();
    const res = await verify('--list', '--base', 'main');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('"verify"');
  });

  it('exits 2 when the PR deletes the config', async () => {
    repo();
    rmSync(join(root, CONFIG));
    commit();
    expect((await verify('--list', '--base', 'main')).code).toBe(2);
  });
});

describe('coverage-map with the verify fields', () => {
  it('prints the same report with and without them', async () => {
    const report = async (): Promise<Record<string, unknown>> => {
      const args = ['coverage-map', 'report', '--json'];
      const res = await invokeCanary(args, { cwd: root });
      // The time of the run is all that two reports may differ in.
      return JSON.parse(res.stdout, (key, value: unknown) =>
        key === 'now' || key === 'generatedAt' ? null : value,
      ) as Record<string, unknown>;
    };
    git('init', '-q', '-b', 'main');
    files();
    config({
      journeys: JOURNEYS.map(({ id, paths }) => ({ id, paths })),
      verify: undefined,
    });
    commit();
    const before = await report();
    config();
    const after = await report();
    expect(after).toEqual(before);
  });
});
