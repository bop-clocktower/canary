/**
 * Path predicates shared by the graph and heuristic tiers, and by the finding
 * filters downstream: what is a test, what is test *support*, and what is
 * hand-authored program source at all.
 */

import { basename, extname } from 'node:path';

import { isCollectedTestFile } from '../../core/test-files.js';

/**
 * The directory rule, plus `*.test.*` / `*.spec.*` over ANY extension -- wider
 * than the collector, which only takes extensions a scanner can read. File
 * names the collector takes are delegated to it rather than restated here.
 */
const TEST_PATH_RE = /(^|\/)tests?\/|\.test\.[^/]+$|\.spec\.[^/]+$/;

/**
 * True if `path` looks like a test file (`tests/**`, `test_*.py`, `*_test.py`,
 * `*.test.*`, `*.spec.*`).
 *
 * The file-name half is {@link isCollectedTestFile}, the same predicate the
 * `review-test` / `flake-check` collector uses (#1748). Restating it here is
 * how `*_test.py` came to be a test to pytest and to canary's own framework
 * registry, yet source to this gate: a diff adding one drew "no test file
 * references" against the test itself.
 */
export function isTestPath(path: string): boolean {
  return (
    TEST_PATH_RE.test(path) ||
    isCollectedTestFile(path.slice(path.lastIndexOf('/') + 1))
  );
}

/**
 * Split a basename's stem into `-`/`_`/`.`-separated components (#565).
 *
 * `playwright-fixture.ts` → `['playwright', 'fixture']`;
 * `user.fixtures.ts` → `['user', 'fixtures']`. The final extension is dropped
 * first so it never appears as a component.
 */
function basenameComponents(path: string): string[] {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.split(/[-_.]/).filter((part) => part.length > 0);
}

/** Basename components that mark a file as test *support* rather than source. */
const FIXTURE_COMPONENTS: ReadonlySet<string> = new Set([
  'fixture',
  'fixtures',
]);

/**
 * True if `path` is test *infrastructure* identified by filename idiom (#565).
 *
 * {@link isTestPath} recognises tests by directory (`tests/**`) or by the
 * `*.test.*` / `*.spec.*` / `test_*.py` naming rules, and the skip layer
 * recognises fixtures by the `fixtures/` *directory* convention. Neither
 * catches a file that is test support by **name** while sitting in an ordinary
 * source directory — the measured cases being a pytest `conftest_otel.py` and a
 * Playwright `playwright-fixture.ts`, both under `scripts/otel_bootstrap/`.
 *
 * Such a file cannot host a test in the sense a coverage finding means: it *is*
 * the harness the tests run inside. Asking it for a covering test inverts the
 * relationship, so a reviewer's only correct response is 👎 — the precision
 * cost #413 and #562 both describe.
 *
 * Two deliberate narrowings:
 *
 *   - **Components, not substrings.** `conftestimonial.py` and
 *     `prefixtures.ts` are ordinary source and must survive. Matching on
 *     `-`/`_`/`.`-separated components is what pytest's own name-based
 *     resolution and the `*.fixtures.ts` idiom actually mean.
 *   - **`conftest` is Python-only.** It is pytest's resolution rule
 *     specifically; a `conftest.js` carries no framework meaning and is left as
 *     source.
 *
 * Known over-match, accepted: a production module genuinely named
 * `fixture-generator.ts` is suppressed. That trade is deliberate — a missed
 * finding on a file named after fixtures costs far less than a finding no
 * reviewer can ever act on, which is what drags `precision = TP / (TP + FP)`
 * below the promotion bar.
 *
 * Kept separate from {@link isTestPath} on purpose: that predicate also decides
 * what *confers* graph coverage, so widening it would let a conftest mark every
 * module it imports as tested — a false negative in place of a false positive.
 */
export function isTestSupportPath(path: string): boolean {
  const components = basenameComponents(path);
  if (path.endsWith('.py') && components.includes('conftest')) return true;
  return components.some((part) => FIXTURE_COMPONENTS.has(part));
}

/** What a TypeScript declaration file ends in: it has no runtime code. */
const DECLARATION_SUFFIXES = ['.d.ts', '.d.mts', '.d.cts'];

/** The same rule for the config that takes globs. */
export const DECLARATION_GLOBS: readonly string[] = DECLARATION_SUFFIXES.map(
  (suffix) => `**/*${suffix}`,
);

/** True if `path` is a TypeScript declaration file. */
export function isDeclarationPath(path: string): boolean {
  return DECLARATION_SUFFIXES.some((suffix) => path.endsWith(suffix));
}

/**
 * Extensions that denote hand-authored, executable program source (#413).
 *
 * The membership rule is deliberately simple and defensible: **a programming
 * language belongs; data, config, markup, and style do not.** Shell (`.sh`,
 * `.bash`, `.zsh`, `.ps1`, `.psm1`) is out since #933: ops and seed scripts drew
 * "no test file references" findings no repo will ever satisfy. `.json`,
 * `.yaml`, `.sql`, `.css`, and `.html` are out (nothing to meaningfully judge).
 * This one set feeds both the heuristic noise filter and the coverage-unit floor.
 *
 * A repo that disagrees at the margins tunes the glob layer
 * (`canary.guardian.pr.heuristicExclude`) rather than this list.
 */
const SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  // TS/JS + component dialects.
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.astro',
  // Python / Ruby / PHP / Perl / Lua.
  '.py',
  '.pyi',
  '.rb',
  '.php',
  '.pl',
  '.pm',
  '.lua',
  // JVM + .NET.
  '.java',
  '.kt',
  '.kts',
  '.scala',
  '.groovy',
  '.clj',
  '.cljs',
  '.cs',
  '.fs',
  '.vb',
  // Systems.
  '.go',
  '.rs',
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.cxx',
  '.hpp',
  '.hh',
  '.m',
  '.mm',
  '.swift',
  // Functional / scientific / other.
  '.ex',
  '.exs',
  '.erl',
  '.dart',
  '.r',
  '.jl',
]);

/**
 * Executable script languages kept OUT of {@link SOURCE_EXTENSIONS} by #933.
 *
 * Out of the source floor is not the same as not code: no test file will ever
 * name a deploy script, so the heuristic finding stays suppressed, but a diff
 * that changes one still changed behaviour that nothing verified (#1748). This
 * set is what lets an abstention say so rather than read like a docs-only PR.
 */
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.psm1',
]);

/** True if `path` is an executable script below the source floor (#1748). */
export function isScriptPath(path: string): boolean {
  return SCRIPT_EXTENSIONS.has(extname(basename(path)).toLowerCase());
}

/**
 * True if `path` looks like hand-authored program source (#413).
 *
 * Used to gate the Tier-3 naming heuristic. That heuristic asks "does any test
 * file reference this file's stem or a top-level symbol?" — for a config
 * dotfile, a lockfile, or a data blob there are no symbols and no test will
 * ever name it, so the verdict is structurally always "uncovered": a guaranteed
 * false positive rather than a signal. An extension-less file (`Makefile`,
 * `Dockerfile`) and a bare dotfile (`.eslintrc`) are both non-source.
 */
export function isSourcePath(path: string): boolean {
  const base = basename(path);
  // `.eslintrc` — `extname` calls this '' already, but a dotfile WITH a real
  // extension (`.eslintrc.json`) must be judged on that extension, which the
  // normal path handles.
  const ext = extname(base).toLowerCase();
  if (!ext) return false;
  return SOURCE_EXTENSIONS.has(ext);
}
