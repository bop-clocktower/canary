/**
 * Depth attribution (wildcat "Depth attribution"): the suite's level wins,
 * normalised through one alias table; with no level, the runner decides.
 * `device` is a tag, never a depth. `local`/`deployed` tags need the base
 * URL and arrive with P2's result readers.
 */
import { baseOf } from '../core/stored-paths.js';
import { isCollectedTestFile } from '../core/test-files.js';
import type { Depth } from './types.js';

const LEVEL_ALIASES: ReadonlyMap<string, Depth> = new Map<string, Depth>([
  ['unit', 'unit'],
  ['component', 'unit'],
  ['api', 'api'],
  ['integration', 'api'],
  ['contract', 'api'],
  ['ui_e2e', 'ui_e2e'],
  ['e2e', 'ui_e2e'],
  ['browser-e2e', 'ui_e2e'],
  ['manual', 'manual'],
  ['perf', 'perf'],
  ['performance', 'perf'],
  ['a11y', 'a11y'],
  ['accessibility', 'a11y'],
]);

export function normalizeLevel(level: string): Depth | null {
  return LEVEL_ALIASES.get(level.trim().toLowerCase()) ?? null;
}

export interface DepthEvidence {
  depths: Depth[];
  tags: string[];
}

/** The runner that runs a test file, for the `wired` level (ci/runners.ts). */
export type Family =
  | 'js-unit'
  | 'playwright'
  | 'cypress'
  | 'newman'
  | 'k6'
  | 'maestro'
  | 'device-js'
  | 'pytest';

const MAESTRO = /(^|\/)\.?maestro\/.*\.ya?ml$/;
const NEWMAN = /\.postman_collection\.json$/;
const K6 = /(^|\/)(k6|load|perf)\/[^/]+\.[cm]?[jt]s$|\.k6\.[cm]?[jt]s$/;
const A11Y = /@axe-core\/|['"]jest-axe['"]|\bexpectAccessible\b/;
/**
 * Parameter lists of an arrow (`(...) =>`, return type allowed), a function
 * (`function name(...)`, `async function (...)`) or a constructor. Call
 * arguments are not parameter lists, so `request.get('/m', { params: {
 * page: 2 } })` is never read as one.
 */
const PARAM_LISTS =
  /\(([^()]*)\)\s*(?::[^()=]*)?=>|\bfunction\b\s*\*?\s*[\w$]*\s*\(([^()]*)\)|\bconstructor\s*\(([^()]*)\)/g;
const PAGE_BINDING = /(?<![.\w$])page\b/;
const BRACES = /\{[^{}]*\}/g;
const PAGE_TYPED = /(?<![.\w$])page\s*\??\s*:\s*Page\b/;
/** A Playwright Page method called on `page` (`page.goto(`, `page.getByRole(`). */
const PAGE_METHOD =
  /(?<![.\w$])page\s*\.\s*(?:goto|click|dblclick|tap|fill|type|press|check|uncheck|hover|focus|selectOption|setInputFiles|locator|frameLocator|getBy\w+|waitFor\w*|reload|goBack|goForward|setContent|setViewportSize|screenshot|evaluate|title|url|route|\$\$?)\s*\(|(?<![.\w$])page\s*\.\s*(?:keyboard|mouse)\s*\./;
/**
 * What precedes a test or hook callback's parameter list: `test('t', async `,
 * `test.beforeEach(async `, `it.only('t', `. Parentheses inside the title
 * are balanced one level deep.
 */
const CALLBACK_BEFORE =
  /\b(?:test|it|beforeEach|afterEach|beforeAll|afterAll)(?:\.\w+)*\s*\((?:(?:[^()]|\([^()]*\))*,\s*)?(?:async\s+)?$/;
/** A Playwright fixture definition binds `use` beside the page. */
const USE_PARAM = /(?<![.\w$])use\b/;

/**
 * The Playwright `page` fixture: `page` destructured in braces in a test
 * or hook callback (or a fixture with `use`), in any position, typed or not
 * (`async ({ page }, testInfo) =>`, `({ page }: { page: Page })`, `async
 * function ({ page })`), or a parameter typed `page: Page`. How the body uses those
 * does not matter, so a test that only hands `page` to a page object
 * counts. A plain positional `page` (`signIn(page)`) counts only when the
 * file calls a Page method on it, so a pagination helper (`async (page:
 * number) =>`, `fetchPage(request, page = 1)`) and an API test's local
 * `page` (`page.json()`) do not (T2).
 */
function usesPage(text: string): boolean {
  const callsPage = PAGE_METHOD.test(text);
  for (const m of text.matchAll(PARAM_LISTS)) {
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 200), at);
    const ctx = { callsPage, callback: CALLBACK_BEFORE.test(before) };
    if (bindsPage(paramsOf(m), ctx)) return true;
  }
  return false;
}

/** The parameter list a `PARAM_LISTS` match captured. */
const paramsOf = (m: RegExpMatchArray): string => m[1] ?? m[2] ?? m[3] ?? '';

/**
 * One parameter list binds a Playwright page: destructured (`{ page }`) in
 * a test or hook callback, a fixture with `use`, or a file that calls a
 * Page method (#1988: a helper's `{ page = 1 }` option is not a page);
 * typed (`p: Page`); or positional when the file calls a Page method.
 */
function bindsPage(
  params: string,
  ctx: { callsPage: boolean; callback: boolean },
): boolean {
  const braced = (params.match(BRACES) ?? []).some((b) => PAGE_BINDING.test(b));
  const owner = ctx.callback || ctx.callsPage || USE_PARAM.test(params);
  if (braced && owner) return true;
  if (PAGE_TYPED.test(params)) return true;
  return ctx.callsPage && PAGE_BINDING.test(params.replace(BRACES, ''));
}
const imports = (pkg: string): RegExp =>
  new RegExp(`(from\\s+|require\\(\\s*)['"]${pkg}['"]`);
const PLAYWRIGHT = imports('@?playwright/test');

/** A collected test file, a Maestro flow, a Newman collection or a k6 script. */
export function isTestEvidence(file: string): boolean {
  return (
    isCollectedTestFile(baseOf(file)) ||
    MAESTRO.test(file) ||
    NEWMAN.test(file) ||
    K6.test(file)
  );
}

interface RunnerRule {
  depth: Depth;
  tag: string | null;
  family: Family;
  test: (file: string, text: string) => boolean;
}

/** First match decides the base depth; a11y evidence is added on top. */
const RUNNERS: readonly RunnerRule[] = [
  {
    depth: 'ui_e2e',
    tag: 'device',
    family: 'maestro',
    test: (f, t) => MAESTRO.test(f) && /^appId:/m.test(t),
  },
  { depth: 'api', tag: null, family: 'newman', test: (f) => NEWMAN.test(f) },
  {
    depth: 'perf',
    tag: null,
    family: 'k6',
    test: (_f, t) => imports('k6(/[a-z]+)?').test(t),
  },
  {
    depth: 'ui_e2e',
    tag: 'device',
    family: 'device-js',
    test: (_f, t) => imports('(detox|appium|webdriverio)').test(t),
  },
  {
    depth: 'ui_e2e',
    tag: null,
    family: 'playwright',
    test: (_f, t) => PLAYWRIGHT.test(t) && usesPage(t),
  },
  {
    depth: 'api',
    tag: null,
    family: 'playwright',
    test: (_f, t) => PLAYWRIGHT.test(t) && /\brequest\b/.test(t),
  },
  {
    depth: 'ui_e2e',
    tag: null,
    family: 'cypress',
    test: (f, t) => /(^|\/)cypress\//.test(f) || /\bcy\.\w+\(/.test(t),
  },
  {
    depth: 'api',
    tag: null,
    family: 'js-unit',
    test: (_f, t) => imports('supertest').test(t),
  },
  {
    depth: 'unit',
    tag: null,
    family: 'js-unit',
    test: (f) => isCollectedTestFile(baseOf(f)),
  },
];

/** Depths the runner evidence in `file` supports; empty when none matched. */
export function runnerDepths(file: string, text: string | null): DepthEvidence {
  const t = text ?? '';
  const rule = RUNNERS.find((r) => r.test(file, t));
  if (rule === undefined) return { depths: [], tags: [] };
  const depths: Depth[] = A11Y.test(t) ? [rule.depth, 'a11y'] : [rule.depth];
  return { depths, tags: rule.tag === null ? [] : [rule.tag] };
}

/**
 * The runner family that runs `file` (the same first-match rules as
 * `runnerDepths`), or null when no rule matched. A collected Python test
 * file is `pytest`.
 */
export function familyOf(file: string, text: string | null): Family | null {
  const t = text ?? '';
  const rule = RUNNERS.find((r) => r.test(file, t));
  if (rule === undefined) return null;
  return rule.family === 'js-unit' && file.endsWith('.py')
    ? 'pytest'
    : rule.family;
}
