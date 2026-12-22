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

const MAESTRO = /(^|\/)\.?maestro\/.*\.ya?ml$/;
const NEWMAN = /\.postman_collection\.json$/;
const K6 = /(^|\/)(k6|load|perf)\/[^/]+\.[cm]?[jt]s$|\.k6\.[cm]?[jt]s$/;
const A11Y = /@axe-core\/|['"]jest-axe['"]|\bexpectAccessible\b/;
/**
 * The Playwright `page` fixture: destructured in a test/hook's parameters
 * (`async ({ request, page }) =>`), or a call on a bare `page` (`page.goto(`).
 * Not any object holding `page`, so `{ params: { page: 2 } }` pagination and
 * `body.page.size` leave an API test at `api`.
 */
const USES_PAGE =
  /\(\s*\{[^{}()]*\bpage\b[^{}()]*\}\s*\)\s*=>|(?<![.\w$])page\.\w+\(/;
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
  test: (file: string, text: string) => boolean;
}

/** First match decides the base depth; a11y evidence is added on top. */
const RUNNERS: readonly RunnerRule[] = [
  {
    depth: 'ui_e2e',
    tag: 'device',
    test: (f, t) => MAESTRO.test(f) && /^appId:/m.test(t),
  },
  { depth: 'api', tag: null, test: (f) => NEWMAN.test(f) },
  {
    depth: 'perf',
    tag: null,
    test: (_f, t) => imports('k6(/[a-z]+)?').test(t),
  },
  {
    depth: 'ui_e2e',
    tag: 'device',
    test: (_f, t) => imports('(detox|appium|webdriverio)').test(t),
  },
  {
    depth: 'ui_e2e',
    tag: null,
    test: (_f, t) => PLAYWRIGHT.test(t) && USES_PAGE.test(t),
  },
  {
    depth: 'api',
    tag: null,
    test: (_f, t) => PLAYWRIGHT.test(t) && /\brequest\b/.test(t),
  },
  {
    depth: 'ui_e2e',
    tag: null,
    test: (f, t) => /(^|\/)cypress\//.test(f) || /\bcy\.\w+\(/.test(t),
  },
  { depth: 'api', tag: null, test: (_f, t) => imports('supertest').test(t) },
  {
    depth: 'unit',
    tag: null,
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
