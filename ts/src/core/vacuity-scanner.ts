/**
 * canary-cassandra -- vacuous-test detection (#612).
 *
 * A vacuous test PASSES WITHOUT PROVING ANYTHING. It has assertions, it goes
 * green, and it goes green identically against the bug it was written to catch,
 * so every gate this repo owns reads it as healthy. Three shipped examples are
 * recorded in #486 and all three cleared coverage, `review-test`, and CI:
 *
 * - an assertion whose expectation could not have been false (`toBe(true)`),
 * - a test whose target was never actually invoked, and
 * - a test whose only assertion was an ABSENCE, which the buggy code satisfied
 *   by crashing before it could do anything.
 *
 * This module is one implementation, consumed by both the `canary vacuity-check`
 * CLI and the promotion gate (`promotion-verdict.ts`, #477). It is deliberately
 * NOT a self-contained `.mjs` skill: #605's accepted risk was that
 * `static_linter` and `quality_scorer` already overlap and a third
 * half-enforcer would be the real defect. `agents/skills/claude-code/
 * canary-cassandra/SKILL.md` drives this CLI rather than carrying a second copy
 * of the detection.
 *
 * ## The fidelity ladder, and why VAC-002 needs one
 *
 * A test's "declared target" is declared nowhere. Inferring it from imports is
 * exactly the heuristic tier STRATEGY.md distrusts, and the issue predicts the
 * failure precisely: a correct integration test gets flagged when the call sits
 * several frames deeper. So:
 *
 * - `annotated` -- the author wrote `@covers <symbol>`. The rule checks THAT
 *   symbol and says so.
 * - `import-inferred` -- no annotation, so the target set is the symbols
 *   imported from relative paths. For VAC-002 a same-file helper whose own body
 *   names one counts as invoking it, exactly one level deep; a longer chain, or
 *   a helper whose body cannot be read, abstains and is counted (#1170).
 *   VAC-003/VAC-005 still close over local declarations to a fixpoint.
 * - neither -- the target cannot be resolved. That is "cannot verify", which is
 *   a finding about the SCAN, so it lands in `skipped` with its reason.
 *
 * The inference reads four binding forms, because #705 measured what happens
 * when it reads one: 65 of 99 findings on canary's own tree were the namespace
 * import, the dynamic import, and the subprocess launch -- tests invoking
 * exactly what they claimed, through a construct the target set could not see.
 * The issue rules out every quiet answer (a threshold, a mute, a widened blanket
 * skip) on the grounds that a suppressed inference and a passing check must not
 * look alike, so the fix is to WIDEN WHAT THE INFERENCE CAN SEE and leave the
 * rule's authority untouched. #1365 extended the same reading to a same-file
 * declaration whose own body launches a script or imports a relative module
 * (see `outOfBandHandles`).
 *
 * A skip is PER RULE, not per test: `VAC-001` needs no target and always runs,
 * so a test whose target is unresolvable is still genuinely `checked` and stays
 * in the denominator. Saying otherwise would understate what was verified. What
 * must not happen is a reader mistaking that for a full pass, which is why
 * `promotion-verdict.ts` puts the skip count in its remedy rather than letting
 * `promote` read as unqualified.
 *
 * ## The denominator
 *
 * `scanVacuity` returns a {@link GateResult}, so a file it could not read
 * reports `checked: 0` and `gateOutcome` structurally refuses to print a pass.
 * A vacuity detector that could itself go quiet and look clean would be the
 * joke telling itself.
 */

import {
  declaresDriverFixture,
  divertE2EInferred,
  importsBrowserDriver,
} from './e2e-context.js';
import {
  type GateOutcome,
  gateOutcome,
  type GateResult,
  type SkipEntry,
  skippedSuffix,
} from './gate-result.js';
import {
  isAbsence,
  isAssertion,
  isThrowingQuery,
  TRIVIAL_PRESENCE_JS,
  TRIVIAL_PRESENCE_PY,
} from './assertion-vocabulary.js';
import {
  chainedHeads,
  enumerateTests,
  frameworkForPath,
  type TestBlock,
} from './static-linter.js';
import { regexLiteralEnd, scanStructure } from './js-literals.js';
import { siblingFinder, type SiblingFinder } from './sibling-proof.js';
import {
  type AnnotatedTarget,
  type AnnotatedVerdict,
  annotatedVerdict,
  destructuredMember,
  OPAQUE_MEMBER_REASON,
  ownTargets,
} from './covers-target.js';
import { hookWiredNames, type LocalDecl, localDecls } from './local-decls.js';
import { dataSubjectReader, divertDataSubject } from './data-subject.js';
import { readTestSource } from './test-source.js';
import {
  bindAliases,
  closeOverLocals,
  HELPER_ABSTAIN_REASON,
  helperVerdict,
  type HelperVerdict,
  identifierPattern,
  mentionsAny,
  oneLevelHelpers,
  type TargetReach,
  unresolvedNames,
} from './target-reach.js';

/** How the target under test was resolved. Mirrors the guardian's ladder. */
export type VacuityFidelity = 'annotated' | 'import-inferred';

export interface VacuityFinding {
  file: string;
  line: number;
  rule: 'VAC-001' | 'VAC-002' | 'VAC-003' | 'VAC-005';
  severity: 'critical' | 'warning';
  /** The test this is about, so a report can group by test rather than line. */
  test: string;
  message: string;
  suggestion: string;
  /** Only set on VAC-002, the one rule whose confidence varies. */
  fidelity?: VacuityFidelity;
}

/**
 * `@covers <symbol>` or `@covers <object>.<member>` -- the explicit rung of the
 * ladder. The whole path is read: stopping at the first name let `list.GET`
 * pass on any use of `list` (#1986). A trailing file extension is not a member,
 * so `@covers store.ts` still names `store`.
 */
const COVERS_PRAGMA =
  /@covers\s+([A-Za-z_$][\w$]*(?:\.(?!(?:[cm]?[jt]sx?|py)\b)[A-Za-z_$][\w$]*)*)/g;

/**
 * An import whose specifier is relative: the local code a test can target.
 *
 * The namespace form (`import * as ns from './x.js'`) needs its own alternative
 * rather than falling out of `(\w+)`: `*` is not a word character, so a file
 * written entirely in namespace imports resolved to an EMPTY target set and
 * every test in it drew a `VAC-002` (#705). On canary's own `agents/skills/test`
 * tree that single omission was the largest share of the 65 findings the issue
 * counted -- `import * as diffscan from '../.../diffscan.mjs'` is the house
 * style there, and `diffscan.findDeletions(...)` is unmistakably an invocation
 * of the target.
 */
const JS_RELATIVE_IMPORT =
  /import\s+(?:type\s+)?(?:\*\s+as\s+(\w+)|\{([^}]*)\}|(\w+))[^'"]*from\s*['"](\.[^'"]*)['"]/g;
const JS_RELATIVE_REQUIRE =
  /(?:const|let|var)\s+(?:\{([^}]*)\}|(\w+))\s*=\s*require\s*\(\s*['"](\.[^'"]*)['"]/g;
/**
 * `const x = await import('./y.js')` / `const { a } = await import('./y.js')`.
 *
 * A dynamic import leaves no static import statement, so a suite that loads its
 * subject this way -- to control module state per test, or to import a module
 * only after an env var is set -- resolved to no target at all (#705).
 */
const JS_DYNAMIC_IMPORT =
  /(?:const|let|var)\s+(?:\{([^}]*)\}|(\w+))\s*=\s*(?:await\s+)?import\s*\(\s*['"](\.[^'"]*)['"]\s*\)/g;
/** A bare `await import('./y.js')` -- no binding, so it names no symbol. */
const JS_BARE_DYNAMIC_IMPORT = /(?<![\w$.])import\s*\(\s*['"]\.[^'"]*['"]\s*\)/;

/**
 * A string literal naming a first-party script -- something a subprocess can be
 * pointed at and that lives in this repo.
 *
 * The discriminator is deliberately the EXTENSION, not the path shape: it is
 * what separates `spawnSync(cli, ...)` where `cli` is
 * `path.join(SCRIPTS, 'cli.mjs')` from `spawnSync('git', args)`. A bare command
 * name is not a repo path and must not make a test look covered.
 */
const SCRIPT_PATH_LITERAL =
  /['"`][^'"`\n]*[\w$)/.-]\.(?:mjs|cjs|jsx?|tsx?|py|sh)['"`]/;

/**
 * A declaration binding one name to an expression -- the statement-bounded form
 * used to spot a handle on a first-party script.
 */
const JS_SIMPLE_DECL =
  /(?:^|\n)[^\S\n]*(?:const|let|var)\s+(\w+)\s*=\s*([^;\n]+)/g;

/** The child-process launchers whose first argument is an executable target. */
const SUBPROCESS_LAUNCH =
  /(?<![\w$.])(?:execFileSync|execSync|spawnSync|execFile|spawn|fork)\s*\(/;
/**
 * Python has no `.`-prefix requirement for a first-party import, so `from x
 * import y` counts. `import os` and the stdlib are excluded by name below --
 * a heuristic, but the alternative is treating every pytest file as
 * unresolvable.
 */
const PY_FROM_IMPORT =
  /^[ \t]*from\s+([\w.]+)\s+import\s+(\([^)]*\)|[^\n#]+)/gm;
const PY_STDLIB = new Set([
  'os',
  'sys',
  'json',
  're',
  'time',
  'math',
  'pathlib',
  'typing',
  'datetime',
  'unittest',
  'pytest',
  'collections',
  'subprocess',
  'tempfile',
  'itertools',
  'functools',
  'socket',
  'uuid',
  'random',
]);

function mk(
  file: string,
  line: number,
  rule: VacuityFinding['rule'],
  severity: VacuityFinding['severity'],
  test: string,
  message: string,
  suggestion: string,
  fidelity?: VacuityFidelity,
): VacuityFinding {
  const f: VacuityFinding = {
    file,
    line,
    rule,
    severity,
    test,
    message,
    suggestion,
  };
  if (fidelity) f.fidelity = fidelity;
  return f;
}

function lineOf(code: string, offset: number): number {
  let n = 1;
  for (let i = 0; i < offset && i < code.length; i += 1) {
    if (code[i] === '\n') n += 1;
  }
  return n;
}

/**
 * The identifiers a comma-separated import clause binds.
 *
 * `{ save as store }` binds `store`; `{ save }` binds `save`. Anything that is
 * not a bare identifier after that (`type Kit`, a stray comment) is dropped --
 * the filter is also what guarantees no name reaching {@link mentionsAny} can
 * carry regex metacharacters.
 */
function clauseNames(list: string | undefined): string[] {
  // Parentheses and newlines stripped first, so the multi-line
  // `from m import (\n  a,\n  b,\n)` form yields names rather than `(a` -- which
  // the identifier filter below silently dropped, taking the whole file's target
  // set with it.
  return (list ?? '')
    .replace(/[()\n]/g, ' ')
    .split(',')
    .map(
      (raw) =>
        raw
          .trim()
          .split(/\s+as\s+/)
          .pop()
          ?.trim() ?? '',
    )
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
}

/** Names an import clause marks inline as types: `P` in `{ type P, save }`. */
function inlineTypeNames(source: string): Set<string> {
  const clauses = [...source.matchAll(JS_RELATIVE_IMPORT)].map((m) => m[2]);
  const typed = clauses.flatMap((c) =>
    (c ?? '').split(',').flatMap((p) => /^\s*type\s+(.+)$/s.exec(p)?.[1] ?? []),
  );
  return new Set(clauseNames(typed.join(',')));
}

/** Python first-party imports: `from x import y`, minus the stdlib by name. */
function pythonImportedTargets(code: string): Set<string> {
  const names = new Set<string>();
  for (const m of code.matchAll(PY_FROM_IMPORT)) {
    const root = m[1]!.split('.')[0]!;
    if (PY_STDLIB.has(root)) continue;
    for (const n of clauseNames(m[2])) names.add(n);
  }
  return names;
}

/**
 * One binding form: which capture holds the `{...}` clause, and which the single
 * name (default import, namespace alias, or `const x = ...`).
 */
const JS_BINDING_FORMS: {
  re: RegExp;
  clause: number;
  singles: number[];
  specifier: number;
}[] = [
  { re: JS_RELATIVE_IMPORT, clause: 2, singles: [1, 3], specifier: 4 },
  { re: JS_RELATIVE_REQUIRE, clause: 1, singles: [2], specifier: 3 },
  { re: JS_DYNAMIC_IMPORT, clause: 1, singles: [2], specifier: 3 },
];

/** Names bound by a relative `import`/`require` whose specifier passes `keep`. */
function relativeImportNames(
  code: string,
  keep: (specifier: string) => boolean,
): Set<string> {
  const names = new Set<string>();
  for (const { re, clause, singles, specifier } of JS_BINDING_FORMS) {
    // Reset explicitly: these are module-level `/g` patterns, so a leftover
    // `lastIndex` from an earlier file would silently skip the head of this one.
    re.lastIndex = 0;
    for (const m of code.matchAll(re)) {
      if (!keep(m[specifier] ?? '')) continue;
      for (const n of clauseNames(m[clause])) names.add(n);
      for (const g of singles) if (m[g]) names.add(m[g]!);
    }
  }
  return names;
}

/** `./required-checks-testkit.js`, `./testkit.js`: shared test plumbing. */
const TESTKIT_SPECIFIER = /testkit[^/]*$/i;

/**
 * Is every inferred target a name imported from a testkit (#1751)?
 *
 * A testkit is shared test plumbing, not the code under test. A workflow-lint
 * suite that parses YAML and imports one helper from
 * `./required-checks-testkit.js` inferred that helper as its target, so every
 * test that read only the YAML drew VAC-002 -- 20 in `leak-gate-workflow.test.ts`.
 * The inference was never about the code under test, so it abstains (named and
 * counted) rather than accusing; `// @covers` still checks such a test.
 */
function onlyTestkitTargets(source: string, direct: Set<string>): boolean {
  const kit = relativeImportNames(source, (s) => TESTKIT_SPECIFIER.test(s));
  return kit.size > 0 && [...direct].every((n) => kit.has(n));
}

/**
 * Names bound to a first-party SCRIPT PATH -- the target of a subprocess test.
 *
 * `agents/skills/test` drives most skill CLIs the way a user does, by spawning
 * them: `const cli = path.join(SCRIPTS, 'cli.mjs'); spawnSync(cli, ['--help'])`.
 * No symbol crosses that boundary, so import-inferred fidelity saw a test that
 * referenced none of its file's imports and reported `VAC-002` on a test that is
 * in fact exercising exactly what it claims (#705).
 *
 * The handle -- `cli` -- is the symbol that stands in for the target, so binding
 * it is what lets the existing machinery work unchanged, `closeOverLocals`
 * included. A launch site must be present in the file: a path literal on its own
 * is data (a fixture, an expected value), not an invocation.
 */
function subprocessScriptHandles(
  source: string,
  code: string,
  decls: LocalDecl[],
): Set<string> {
  const names = new Set<string>();
  if (!SUBPROCESS_LAUNCH.test(source)) return names;
  const launchers = closeOverLocals(decls, LAUNCH_NAMES);
  JS_SIMPLE_DECL.lastIndex = 0;
  for (const m of source.matchAll(JS_SIMPLE_DECL)) {
    const [, name, rhs] = m as unknown as [string, string, string];
    // A literal that is only compared (`p === 'x.mjs'`) is never the value.
    if (!SCRIPT_PATH_LITERAL.test(rhs.replace(COMPARED_LITERAL, ''))) continue;
    if (!isHelperInput(name, rhs, code, decls, launchers)) names.add(name);
  }
  return names;
}

const COMPARED_LITERAL = /[!=]==?\s*(['"`])(?:(?!\1).)*\1/g;
const LAUNCH_NAMES = new Set(
  'execFileSync execSync spawnSync execFile spawn fork'.split(' '),
);

/**
 * `found = findCalls('x.sh', text)`: the file name is input to a same-file
 * helper that launches nothing, and no launch is given the result (#1231).
 * Every other spelling is read as a path: a list of path spellings never ends,
 * and a missed one hides a real finding.
 */
function isHelperInput(
  name: string,
  rhs: string,
  code: string,
  decls: LocalDecl[],
  launchers: Set<string>,
): boolean {
  const call = /^(?:await\s+)?(\w+)\s*\(/.exec(rhs);
  if (call === null || launchers.has(call[1]!)) return false;
  if (!decls.some((d) => d.names.includes(call[1]!))) return false;
  const close = closingParen(rhs, call[0].length - 1);
  if (close >= 0 && SCRIPT_PATH_LITERAL.test(rhs.slice(close))) return false;
  const built = closeOverLocals(decls, new Set([name]));
  const callees = [...launchers].filter((n) => /^\w+$/.test(n)).join('|');
  const launches = new RegExp(`(?<![\\w$.])(?:${callees})\\s*\\(`, 'g');
  return !callArguments(code, code, launches).some((a) =>
    mentionsAny(a, built),
  );
}

/**
 * Does this test body itself reach first-party code the target set cannot name?
 *
 * Two shapes, both of which leave no identifier to match: a subprocess launched
 * at a script path written inline (`spawnSync(path.join(D, 'cli.mjs'), ...)`),
 * and a bare `await import('./x.js')` whose result is never bound. Read from the
 * ORIGINAL source rather than the blanked copy, because the evidence in both
 * cases IS the string literal.
 *
 * `SUBPROCESS_LAUNCH` and `SCRIPT_PATH_LITERAL` are required together: a test
 * that spawns `git` and separately mentions a `.py` fixture path is not covered
 * by either half alone.
 */
function reachesOutOfBandTarget(rawBody: string): boolean {
  if (SUBPROCESS_LAUNCH.test(rawBody) && SCRIPT_PATH_LITERAL.test(rawBody))
    return true;
  return JS_BARE_DYNAMIC_IMPORT.test(rawBody);
}

/**
 * Same-file declarations whose OWN body reaches first-party code out of band --
 * each is a handle on the target, exactly as an import binding is (#1365).
 *
 * #705 read only the one-line forms, `const cli = '<script literal>'` and
 * `const x = await import('./y.js')`, and a consumer monorepo writes neither:
 *
 * - a subprocess helper Prettier wraps onto a second line, or a `function`
 *   helper, launching a script written inline at the call;
 * - `(await import('./y.js')).default` / `.named`, where a `(` precedes the
 *   `import`, and `({ a } = await import('./y.js'))` assigned in a hook;
 * - a wrapper, `const importRoute = () => import('../route.js')`. Binding the
 *   WRAPPER is enough: `const { POST } = await importRoute()` then reaches it
 *   as an ordinary one-level helper, at module scope or inside the test.
 *
 * The evidence is a string literal, so it is read from the ORIGINAL source at
 * the blanked declaration's offsets (blanking preserves them). It is stricter
 * than {@link reachesOutOfBandTarget}'s per-test read, because a handle also
 * makes a file with no import resolvable, and so arms VAC-002 for every OTHER
 * test in it: the script literal must be an ARGUMENT of the launch, and the
 * relative specifier an argument of a real `import(` or (#1672) `require(`
 * call. A helper that runs `git ls-files` and then filters on `'.d.ts'` is not
 * a handle (measured on canary's own `typecheck-denominator.test.ts`), and a
 * bare command (`spawnSync('git', ...)`) never is.
 *
 * The specifier may also be a NAME bound to a first-party script path (#1365,
 * reopened by #1751): `const { a } = (await import(SCRIPT_URL)) as T` and
 * `lib = await import(LIB)`, where `SCRIPT_URL` is
 * `pathToFileURL(join(..., 'install-siren.mjs')).href`. That is how canary's
 * own script suites load their subject, and 74 VAC-002 findings in 8 files
 * were this one shape. `paths` holds those names; see {@link scriptPathNames}.
 */
function outOfBandHandles(
  source: string,
  decls: LocalDecl[],
  paths: Set<string>,
): Set<string> {
  const names = new Set<string>();
  const firstParty = (a: string) =>
    RELATIVE_SPECIFIER_ARG.test(a) || mentionsAny(a, paths);
  for (const d of decls) {
    const raw = source.slice(d.start, d.start + d.body.length);
    const reaches =
      callArguments(d.body, raw, LAUNCH_CALLS).some((a) =>
        SCRIPT_PATH_LITERAL.test(a),
      ) ||
      [DYNAMIC_IMPORT_CALLS, REQUIRE_CALLS].some((re) =>
        callArguments(d.body, raw, re).some(firstParty),
      );
    if (reaches) for (const n of d.names) names.add(n);
  }
  return names;
}

/**
 * Same-file names whose declaration holds a first-party script path literal --
 * `const LIB = pathToFileURL(join(ROOT, 'lib', 'x.mjs')).href`. A name, not a
 * target: it only makes an `import(LIB)` first-party (see
 * {@link outOfBandHandles}), so a path that is never imported binds nothing.
 */
function scriptPathNames(source: string, decls: LocalDecl[]): Set<string> {
  const names = new Set<string>();
  for (const d of decls) {
    const raw = source.slice(d.start, d.start + d.body.length);
    if (SCRIPT_PATH_LITERAL.test(raw)) for (const n of d.names) names.add(n);
  }
  return names;
}

const LAUNCH_CALLS = new RegExp(SUBPROCESS_LAUNCH.source, 'g');
const DYNAMIC_IMPORT_CALLS = /(?<![\w$.])import\s*\(/g;
const REQUIRE_CALLS = /(?<![\w$.])require\s*\(/g;
const RELATIVE_SPECIFIER_ARG = /^\(\s*['"`]\./;

/**
 * The raw argument text, `(` included, of every call `re` finds in `code`.
 *
 * The call is found in the BLANKED copy, so a call written inside a fixture
 * string is never seen (review of #1667: `"... await import('./m.js')"` made
 * its holder a handle); only the argument literal is read from `raw`.
 */
function callArguments(code: string, raw: string, re: RegExp): string[] {
  re.lastIndex = 0;
  return [...code.matchAll(re)].map((m) => {
    const open = m.index! + m[0].length - 1;
    const close = closingParen(code, open);
    return raw.slice(open, close < 0 ? raw.length : close);
  });
}

/** Names imported from first-party (relative) modules. */
function importedTargets(code: string, python: boolean): Set<string> {
  return python
    ? pythonImportedTargets(code)
    : relativeImportNames(code, () => true);
}

/**
 * `mod = await import('../x')`, assigning a module-scope `let mod;` (#1672).
 * The match is a plain assignment ANYWHERE in the file -- a hook is the common
 * case, but a test body or a helper counts the same; it is not scoped to hooks
 * (#1681). Only an assignment that REACHES the target binds the name: a
 * relative `import(`/`require(` makes a handle (added to `direct`), and a
 * right-hand side naming a direct target makes a one-level helper. Any other
 * stays unresolved, so #1170's abstention still holds.
 */
const JS_PLAIN_ASSIGN =
  /(?<![\w$.])([A-Za-z_$][\w$]*)[^\S\n]*=(?![=>])[^\S\n]*([^;\n]+)/g;

function pendingAssigns(code: string, decls: LocalDecl[]): LocalDecl[] {
  const pending = unresolvedNames(code, decls);
  const assigns: LocalDecl[] = [];
  JS_PLAIN_ASSIGN.lastIndex = 0;
  for (const m of code.matchAll(JS_PLAIN_ASSIGN)) {
    if (!pending.has(m[1]!)) continue;
    const body = m[2]!;
    assigns.push({
      names: [m[1]!],
      body,
      start: m.index! + m[0].length - body.length,
    });
  }
  return assigns;
}

/** The {@link pendingAssigns} that bind a target or a one-level helper. */
function reachingAssigns(
  assigns: LocalDecl[],
  direct: Set<string>,
): LocalDecl[] {
  return assigns.filter(
    (d) => direct.has(d.names[0]!) || mentionsAny(d.body, direct),
  );
}

/** Add the module-level `let`s a setup hook wires to a target (#1388). */
function bindHookWired(
  code: string,
  decls: LocalDecl[],
  direct: Set<string>,
): void {
  const reach = new Set([...direct, ...oneLevelHelpers(decls, direct)]);
  const pending = unresolvedNames(code, decls);
  for (const n of hookWiredNames(code, pending, (s) => mentionsAny(s, reach)))
    direct.add(n);
}

/** The reach of `direct` through `decls`, once both are final. */
function reachOf(
  code: string,
  decls: LocalDecl[],
  direct: Set<string>,
  python: boolean,
): TargetReach {
  return {
    direct,
    reaching: closeOverLocals(decls, direct),
    oneLevel: oneLevelHelpers(decls, direct),
    unresolved: python ? new Set() : unresolvedNames(code, decls),
  };
}

/** One body line: blanked `text`, the same offsets unblanked as `raw`. */
interface BodyLine {
  text: string;
  raw: string;
  line: number;
}

/**
 * Body lines of a test, paired with their 1-based line numbers.
 *
 * Blanking is offset-preserving, so the raw slice splits into lines of exactly
 * the same lengths -- `raw` is what VAC-001 compares (#1171).
 */
function bodyLines(code: string, source: string, block: TestBlock): BodyLine[] {
  const first = lineOf(code, block.bodyStart);
  const raw = source
    .slice(block.bodyStart, block.bodyStart + block.body.length)
    .split('\n');
  return block.body
    .split('\n')
    .map((text, i) => ({ text, raw: raw[i] ?? text, line: first + i }));
}

type Span = [number, number];

/** A line's comment spans, and whether a `/*` is still open at its end. */
interface LineComments {
  spans: Span[];
  open: boolean;
}

/**
 * The comment spans of one line, half-open -- the ONE definition of a comment
 * that the verdict filter and the annotation walk share (#1691).
 *
 * Quote-aware either way: a comment opener inside a closed string is content.
 * Callers pass blanked text, where that is already true, but the definition
 * must not depend on it.
 *
 * - Python: only `#` opens a comment, running to the end of the line. `//` is
 *   floor division and `/*` is not a token, so reading the JS forms blanked
 *   `10 // target(5)` down to `10` -- a false VAC-002.
 * - JS/TS: only `//` and `/*` (so `/**`) open a comment (#1704). `inBlock`
 *   says a `/*` from an earlier line is still open, so a block's middle lines
 *   are comment because the block is open -- not because they start with `*`.
 *   A line's first character decides nothing: `#count = f()` is a private
 *   field and `* f()` a continuation, both code.
 */
function commentSpans(
  line: string,
  python: boolean,
  inBlock: boolean,
  before = '',
): LineComments {
  if (!python) return jsCommentSpans(line, inBlock, before);
  const spans: Span[] = [];
  for (const m of line.matchAll(PY_STRING_OR_COMMENT)) {
    if (m[0].startsWith('#')) spans.push([m.index, m.index + m[0].length]);
  }
  return { spans, open: false };
}

/**
 * The JS walk: a regex literal is stepped over before the token is tried, so
 * a `//` or `/*` in `/[//]/g` is regex content, not a comment that swallows
 * the rest of the line. Blanking leaves regex content intact, so this is the
 * only place that can tell them apart. `regexLiteralEnd` decides division vs
 * regex from the previous significant character, so `a / b // c` still ends
 * in a comment. `before` is the code line above: a line that opens with `/`
 * (`/ 2 // c`, or JSX `/>); // c`) is judged by how that line ends (#1704).
 */
function jsCommentSpans(
  line: string,
  inBlock: boolean,
  before: string,
): LineComments {
  const context = before === '' ? '' : `${before}\n`;
  const code = context + line;
  const spans: Span[] = [];
  let i = 0;
  if (inBlock) {
    const close = line.indexOf('*/');
    if (close < 0) return { spans: [[0, line.length]], open: true };
    spans.push([0, close + 2]);
    i = close + 2;
  }
  let open = false;
  while (i < line.length) {
    const regexEnd = regexLiteralEnd(code, context.length + i);
    if (regexEnd !== null) {
      i = regexEnd - context.length;
      continue;
    }
    STRING_OR_COMMENT.lastIndex = i;
    const m = STRING_OR_COMMENT.exec(line);
    if (m === null) {
      i += 1;
      continue;
    }
    if (m[0].startsWith('/')) {
      spans.push([i, i + m[0].length]);
      // `/*/` ends in `*/` but does not close: the close needs its own `*`.
      const t = m[0];
      open = t.startsWith('/*') && (t.length < 4 || !t.endsWith('*/'));
    }
    i += m[0].length;
  }
  return { spans, open };
}

/**
 * One token AT the cursor (sticky): an escape, a closed string (skipped, so
 * its `//` is content), or a comment -- `//` to the end, `/*` to its close or
 * the end.
 */
const STRING_OR_COMMENT =
  /\\.|(['"`])(?:\\.|(?!\1)[^\\])*\1|\/\/.*|\/\*.*?(?:\*\/|$)/y;

/** The Python form of {@link STRING_OR_COMMENT}: `#` to the end is a comment. */
const PY_STRING_OR_COMMENT = /\\.|(['"])(?:\\.|(?!\1)[^\\])*\1|#.*/g;

/** `line` with every comment span replaced by spaces, length preserved. */
function blankSpans(line: string, spans: Span[]): string {
  let out = line;
  for (const [start, end] of spans) {
    out = out.slice(0, start) + ' '.repeat(end - start) + out.slice(end);
  }
  return out;
}

/** Is `line`, read on its own, nothing but comment (blank lines are not)? */
function isComment(line: string, python: boolean): boolean {
  return (
    line.trim() !== '' &&
    blankSpans(line, commentSpans(line, python, false).spans).trim() === ''
  );
}

/**
 * The body lines the rules read: comment-only lines dropped, and comment spans
 * blanked out of the rest -- from `raw` too, at the same offsets, so VAC-001
 * never compares a comment tail (#1691). A `/*` left open carries into the
 * next line, so a multi-line block is comment to its `*\/` (#1704).
 */
function codeLines(lines: BodyLine[], python: boolean): BodyLine[] {
  let open = false;
  let before = '';
  return lines.flatMap((l) => {
    const c = commentSpans(l.text, python, open, before);
    open = c.open;
    if (c.spans.length === 0) {
      if (l.text.trim() !== '') before = l.text;
      return [l];
    }
    const text = blankSpans(l.text, c.spans);
    if (text.trim() === '') return [];
    before = text;
    return [{ ...l, text, raw: blankSpans(l.raw, c.spans) }];
  });
}

/** The text inside a balanced `expect(...)`, or null. */
/**
 * The index of the `)` balancing the `(` at `open`, or -1.
 *
 * Shared so that BOTH sides of a comparison are extracted by the same strategy.
 * They were not: the expected side used a paren-excluding character class, so
 * `expect(res.status()).toBe(res.status())` -- textually self-comparing and
 * incapable of failing -- was passed over while `expect(code).toBe(code)` was
 * flagged (#1076). The call form is the common shape in API and integration
 * suites, so the rule was weakest exactly where it mattered most.
 */
function closingParen(line: string, open: number): number {
  let depth = 0;
  for (let i = open; i < line.length; i += 1) {
    if (line[i] === '(') depth += 1;
    else if (line[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function expectArgument(line: string): string | null {
  const open = line.indexOf('expect(');
  if (open < 0) return null;
  const close = closingParen(line, open + 'expect'.length);
  return close < 0 ? null : line.slice(open + 'expect('.length, close);
}

/**
 * The matcher following `expect(...)`: its argument, and whether it is negated.
 *
 * The negation is returned rather than swallowed. `expect(v).not.toBe(v)` has
 * identical texts on both sides, so a comparison that ignored `.not` reported it
 * as `VAC-001` -- "no implementation can fail it" -- about an assertion that can
 * only ever FAIL. Inverting the rule's own claim is worse than missing the case,
 * and it was a `critical` finding that BLOCKS promotion. `pyTautology` already
 * guarded the analogous `assert False`; the JS path had no equivalent.
 *
 * The search starts AFTER the balanced close of `expect(...)`, so a call inside
 * the actual side (`expect(x.toString()).toBe(y)`) cannot be mistaken for the
 * matcher now that the argument is no longer restricted to paren-free text.
 */
function matcherOf(
  line: string,
): { argument: string; start: number; negated: boolean } | null {
  const expectOpen = line.indexOf('expect(');
  let after = 0;
  if (expectOpen >= 0) {
    const expectClose = closingParen(line, expectOpen + 'expect'.length);
    if (expectClose < 0) return null;
    after = expectClose + 1;
  }
  const m = /\.\s*(not\s*\.\s*)?to\w+\s*\(/.exec(line.slice(after));
  if (!m) return null;
  const open = after + m.index + m[0].length - 1;
  const close = closingParen(line, open);
  if (close < 0) return null;
  return {
    argument: line.slice(open + 1, close),
    start: open + 1,
    negated: m[1] !== undefined,
  };
}

function normalize(expr: string): string {
  return expr.replace(/\s+/g, '');
}

/**
 * `expr` with whitespace removed everywhere EXCEPT inside string literals.
 *
 * VAC-001's comparison key (#1171). The sides used to be compared on the
 * BLANKED line, where every string's content is spaces, and `normalize` then
 * deleted those spaces too -- so `score(9, 0, "severe")` and
 * `score(9, 0, "unknown")` both became `score(9,0,"")` and a comparison of two
 * different calls was reported as a `critical` self-comparison. Reading the raw
 * text keeps the arguments; keeping whitespace inside quotes keeps `'a b'` and
 * `'ab'` apart.
 */
function normalizeExpression(expr: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < expr.length; i += 1) {
    const c = expr[i]!;
    if (quote !== null) {
      out += c;
      if (c === '\\' && i + 1 < expr.length) out += expr[(i += 1)]!;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
    } else if (!/\s/.test(c)) {
      out += c;
    }
  }
  return out;
}

/** Same-length spans of the raw line, compared as full call expressions. */
function sameExpression(
  raw: string,
  a: [number, number],
  e: [number, number],
): boolean {
  const left = normalizeExpression(raw.slice(...a));
  const right = normalizeExpression(raw.slice(...e));
  return left !== '' && left === right;
}

/**
 * A call (`f(`, `f?.(`, `f!(`, `f()(`), a tagged template, `new` or `await`:
 * the marks of an EVALUATION, read on blanked text so a `(` inside a string
 * cannot count.
 */
const EVALUATION = /(?:[\w$)\]]!?|\?\.)\s*[(`]|\b(?:new|await)\b/;

/**
 * Is `expr` the same value on both sides -- a literal, an identifier or a
 * member path -- rather than an evaluation? Each side of `f(1)` vs `f(1)` runs
 * separately, so an implementation returning a fresh object or a random value
 * per call fails it: a determinism test, not a self-comparison (#1233). There
 * is no advisory channel to downgrade it into, so it is not reported.
 */
function isBinding(expr: string): boolean {
  return !EVALUATION.test(expr);
}

/**
 * VAC-001 for one JS/TS line.
 *
 * Structure is read from `line` (blanked, so a `)` inside a string cannot
 * unbalance the extraction) and the two sides are then compared on `raw`, the
 * same offsets in the unblanked source, so string arguments count (#1171).
 */
function jsTautology(line: string, raw: string): boolean {
  const actual = expectArgument(line);
  const matcher = matcherOf(line);
  if (actual === null || matcher === null || matcher.negated) return false;
  if (normalize(actual) === '' || normalize(matcher.argument) === '')
    return false;
  // One side suffices: a binding never matches an evaluation textually.
  if (!isBinding(actual)) return false;
  const aStart = line.indexOf('expect(') + 'expect('.length;
  return sameExpression(
    raw,
    [aStart, aStart + actual.length],
    [matcher.start, matcher.start + matcher.argument.length],
  );
}

/** VAC-001 for one pytest line; `raw` is the unblanked line (#1171). */
function pyTautology(line: string, raw: string): boolean {
  const t = line.trim();
  // `assert False` is a deliberate unreachable marker -- it can only ever fail,
  // so it is the opposite of vacuous and must never be flagged.
  if (/^assert\s+True\s*(?:,|$)/.test(t)) return true;
  // Same reason `.not` is excluded above: `assert x != x` can only ever fail.
  const cmp = /^assert\s+(.+?)\s*==\s*(.+?)\s*(?:,|$)/d.exec(t);
  if (!cmp?.indices || !isBinding(cmp[1]!)) return false;
  const lead = line.length - line.trimStart().length;
  const shift = ([s, e]: [number, number]): [number, number] => [
    s + lead,
    e + lead,
  ];
  return sameExpression(raw, shift(cmp.indices[1]!), shift(cmp.indices[2]!));
}

function scanBlock(
  ctx: ScanContext,
  block: TestBlock,
  covers: string[],
  skipped: SkipEntry[],
  outOfBand: boolean,
): VacuityFinding[] {
  const { code, source, path: file, python } = ctx;
  const inference = inferenceAt(ctx.inference, block.bodyStart);
  const lines = codeLines(bodyLines(code, source, block), python);
  // The verdict reads the comment-stripped lines, not `block.body`: a body
  // runs to the next declaration, so the raw text also owns the comment above
  // the NEXT test, and prose naming a target is not an invocation (#1681).
  const body = lines.map((l) => l.text).join('\n');
  const { targets, findings } =
    covers.length > 0
      ? judgeAnnotated(ctx, block, body, covers)
      : judgeInferred(ctx, block, body, inference, outOfBand, skipped);
  return [
    ...tautologies(lines, block, file, python),
    ...findings,
    ...absenceOnly(ctx, lines, block, targets, skipped),
    ...presenceOnBystander(lines, block, file, python, targets),
  ];
}

/** VAC-002's answer, and the names the later rules accept as the target. */
interface TargetJudgment {
  targets: Set<string> | null;
  findings: VacuityFinding[];
}

function judgeInferred(
  ctx: ScanContext,
  block: TestBlock,
  body: string,
  inference: TargetInference | null,
  outOfBand: boolean,
  skipped: SkipEntry[],
): TargetJudgment {
  const targets = inference?.reaching ?? null;
  const verdict = outOfBand ? 'invoked' : helperVerdict(body, inference);
  if (verdict === 'never' && isTypeLevel(body, inference)) {
    skipped.push({
      name: skipLabel('VAC-002', ctx.path, block),
      reason: TYPE_LEVEL_REASON,
    });
    return { targets, findings: [] };
  }
  noteHelperAbstention(ctx, block, [verdict]);
  const findings =
    verdict === 'never' ? [inferredNeverInvoked(ctx.path, block)] : [];
  return { targets, findings };
}

/**
 * Every tag is judged on its own (#1986): reading only the nearest one let a
 * wrong `@covers` above a right one go unchecked.
 */
function judgeAnnotated(
  ctx: ScanContext,
  block: TestBlock,
  body: string,
  covers: string[],
): TargetJudgment {
  const targets = new Set<string>();
  const verdicts: AnnotatedVerdict[] = [];
  const findings: VacuityFinding[] = [];
  for (const symbol of covers) {
    const target = ctx.annotated(symbol, block);
    for (const n of ownTargets(target)) targets.add(n);
    const verdict = annotatedVerdict(body, target);
    verdicts.push(verdict);
    if (verdict === 'never')
      findings.push(annotatedNeverInvoked(ctx.path, block, symbol));
  }
  noteHelperAbstention(ctx, block, verdicts);
  return { targets, findings };
}

/**
 * Abstain, counted: the way to the target is too deep or too opaque to judge,
 * and #1170's contract is that such a test is neither passed in silence nor
 * accused. One entry per test, because `helperAbstained` counts tests.
 */
function noteHelperAbstention(
  ctx: ScanContext,
  block: TestBlock,
  verdicts: AnnotatedVerdict[],
): void {
  const opaque = verdicts.find((v) => v !== 'invoked' && v !== 'never');
  if (opaque === undefined) return;
  ctx.helperAbstentions.push({
    name: skipLabel('VAC-002', ctx.path, block),
    reason: ABSTAIN_REASON[opaque as keyof typeof ABSTAIN_REASON],
  });
}

const ABSTAIN_REASON = {
  ...HELPER_ABSTAIN_REASON,
  opaque: OPAQUE_MEMBER_REASON,
} as const;

const TYPE_LEVEL_REASON =
  'type-level test: it checks an imported type, so tsc proves it rather than the runner; make sure test files are typechecked';

/**
 * Does the body CHECK a type imported inline (`import { type Props, save }`)
 * (#1366)? An annotation (`const p: Props`) is not a check, so a runtime test
 * that merely uses the type is still judged.
 */
function isTypeLevel(body: string, inference: TargetInference | null): boolean {
  return (
    inference !== null &&
    /\b(?:satisfies|expectTypeOf|assertType)\b/.test(body) &&
    mentionsAny(body, inference.types)
  );
}

/**
 * VAC-001 -- deterministic, hence `critical`: an expectation identical to the
 * value it checks cannot fail for any implementation.
 */
function tautologies(
  lines: BodyLine[],
  block: TestBlock,
  file: string,
  python: boolean,
): VacuityFinding[] {
  return lines
    .filter((l) =>
      python ? pyTautology(l.text, l.raw) : jsTautology(l.text, l.raw),
    )
    .map((l) =>
      mk(
        file,
        l.line,
        'VAC-001',
        'critical',
        block.name,
        'Assertion compares a value with itself; no implementation can fail it.',
        'Assert the value the code under test should have produced, not the input.',
      ),
    );
}

/**
 * VAC-002 -- the target is never referenced anywhere in the body.
 *
 * An annotated target must be referenced by CODE (`lines` is comment-free). A
 * JS body runs to the next declaration, so it carries the NEXT test's
 * `// @covers` comment; read as a reference, the same annotation repeated above
 * consecutive tests cleared every one of them but the last (#1232).
 */
function annotatedNeverInvoked(
  file: string,
  block: TestBlock,
  symbol: string,
): VacuityFinding {
  return mk(
    file,
    block.line,
    'VAC-002',
    'warning',
    block.name,
    `Declared target \`${symbol}\` is never referenced in this test.`,
    'Invoke the target, or correct the @covers annotation to name what the test actually exercises.',
    'annotated',
  );
}

function inferredNeverInvoked(file: string, block: TestBlock): VacuityFinding {
  return mk(
    file,
    block.line,
    'VAC-002',
    'warning',
    block.name,
    'This test references none of the symbols the file imports from first-party modules.',
    'If the target is reached indirectly, add `// @covers <symbol>` so the check verifies the real target instead of inferring one.',
    'import-inferred',
  );
}

/**
 * VAC-003 -- every assertion is an absence, AND none of them observes the
 * target.
 *
 * That second clause is not a refinement, it is the rule. The first cut omitted
 * it and reported 254 findings across canary's 2154 tests, nearly all of the
 * form `expect(isCI()).toBe(false)` -- a perfectly good negative test, because
 * the assertion invokes the target, so the target provably ran and the `false`
 * is load-bearing. The #486 katana defect is the other shape:
 * `expect(existsSync(ledger)).toBe(false)` after a bare call, where the absence
 * is observed on a BYSTANDER and the buggy code satisfied it by exiting before
 * the write. Reported at the first absence assertion, the line an author adds a
 * precondition next to.
 */
/**
 * A test title safe to put in a skip label: its first line, capped at 80.
 *
 * The title parser can mis-read a declaration and hand back the source after
 * it (#860 -- whole `describe` bodies reached the summary line). Bounding the
 * label here means a parser slip degrades to a truncated name, never a flood.
 */
export function boundedTitle(name: string): string {
  const first = name.split('\n', 1)[0]!.trim();
  return first.length > 80 ? `${first.slice(0, 80)}…` : first;
}

function skipLabel(rules: string, file: string, block: TestBlock): string {
  return `${file}:${block.line} ${rules} (${boundedTitle(block.name)})`;
}

/**
 * A VAC-003 skip that rests on another test (#1363): flagged in the JSON so a
 * consumer can audit the guards that would not notice a no-op target alone.
 */
interface SiblingSkip extends SkipEntry {
  sibling_positive: true;
}

const SIBLING_REASON =
  'absence-only, but another test in the same describe asserts a positive result of the same target, so this is a guard rather than a vacuous test';

function absenceOnly(
  ctx: ScanContext,
  lines: { text: string; line: number }[],
  block: TestBlock,
  targets: Set<string> | null,
  skipped: SkipEntry[],
): VacuityFinding[] {
  const { path: file, python } = ctx;
  // A Playwright locator shares Testing Library's names but is lazy.
  const queriesThrow = !python && !inE2EContext(ctx, block);
  if (targets === null) return [];
  const assertions = lines.filter((l) => isAssertion(l.text, python));
  if (assertions.length === 0) {
    // Zero recognised assertions is unanswerable, not clean: either the test
    // asserts nothing (which is `LINT-006`'s finding, not this rule's) or its
    // assertion style is one the vocabulary does not know. Both are "cannot
    // verify", so both are recorded rather than passed over in silence.
    skipped.push({
      name: skipLabel('VAC-003', file, block),
      reason:
        'no recognised assertion, so absence-only could not be judged -- the test may assert nothing (LINT-006) or use an unrecognised assertion style',
    });
    return [];
  }
  if (!assertions.every((l) => isAbsence(l.text, python))) return [];
  if (assertions.some((l) => mentionsAny(l.text, targets))) return [];
  if (queriesThrow && lines.some((l) => isThrowingQuery(l.text))) return [];
  if (ctx.siblings(block, targets, queriesThrow)) {
    const skip: SiblingSkip = {
      name: skipLabel('VAC-003', file, block),
      reason: SIBLING_REASON,
      sibling_positive: true,
    };
    skipped.push(skip);
    return [];
  }
  return [
    mk(
      file,
      assertions[0]!.line,
      'VAC-003',
      'warning',
      block.name,
      'Every assertion in this test asserts an absence, and none of them observes the target.',
      'Add one assertion proving the operation actually ran (exit code, returned value, a positive existence) -- otherwise the test passes identically when the code crashed before doing anything.',
    ),
  ];
}

const SUBJECT_ROOT = /^([A-Za-z_$][\w$]*)(?:\.[A-Za-z_$][\w$]*)*$/;

/** True for a Python module root the target inference treats as stdlib. */
export function isPythonStdlibModule(moduleRoot: string): boolean {
  return PY_STDLIB.has(moduleRoot);
}

function subjectRoot(expr: string | null | undefined): string | null {
  return expr ? (SUBJECT_ROOT.exec(normalize(expr))?.[1] ?? null) : null;
}

/** The root identifier a trivial presence assertion observes, or null. */
function presenceSubject(text: string, python: boolean): string | null {
  const t = text.trim();
  if (python) return subjectRoot(TRIVIAL_PRESENCE_PY.exec(t)?.[1]);
  return TRIVIAL_PRESENCE_JS.test(t) ? subjectRoot(expectArgument(t)) : null;
}

/**
 * Every binding of a name inside the body: `const x = rhs` / `x = rhs` (JS) or
 * `x = rhs` (pytest), with the RHS bounded to its own line.
 *
 * Deliberately NOT `closeOverLocals`: that bounds a declaration at its next
 * sibling, so a `const subs = [...]` inside a test absorbs the rest of the test
 * -- including the target call -- and `subs` reads as reaching the target. That
 * is exactly the bystander this rule exists to see.
 */
function bodyBindings(
  lines: { text: string; line: number }[],
  python: boolean,
): { name: string; rhs: string; declared: boolean }[] {
  const re = python
    ? /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*(.*)$/
    : /^\s*(const\s+|let\s+|var\s+)?([A-Za-z_$][\w$]*)\s*=(?!=)\s*(.*)$/;
  const out: { name: string; rhs: string; declared: boolean }[] = [];
  for (const { text } of lines) {
    const m = re.exec(text);
    if (!m) continue;
    if (python) out.push({ name: m[1]!, rhs: m[2]!, declared: true });
    else out.push({ name: m[2]!, rhs: m[3]!, declared: m[1] !== undefined });
  }
  return out;
}

/** Is `rhs` a whole statement on its line? A dangling bracket means it is not. */
function balanced(rhs: string): boolean {
  let d = 0;
  for (const c of rhs) {
    if (c === '(' || c === '[' || c === '{') d += 1;
    else if (c === ')' || c === ']' || c === '}') d -= 1;
  }
  return d === 0;
}

/**
 * VAC-005 -- every assertion is a trivially true presence check, and its subject
 * is a BYSTANDER: a name the test itself bound, never from anything reaching the
 * target (#870). The mirror image of VAC-003:
 *
 * ```js
 * const subs = [{ id: 's1' }];
 * matchSubmissions([], subs);
 * expect(subs).toBeDefined();   // true before the call, true after it
 * ```
 *
 * The bystander clause is the rule, for the same reason VAC-003's is:
 * `const r = target(); expect(r).toBeDefined()` DOES observe the target, and a
 * throw from it would fail the test. Anything the rule cannot prove is a
 * bystander -- a name bound in a hook or at module scope, a multi-line RHS --
 * yields no finding, so the error direction is always a miss, never a false
 * accusation.
 */
function presenceOnBystander(
  lines: { text: string; line: number }[],
  block: TestBlock,
  file: string,
  python: boolean,
  targets: Set<string> | null,
): VacuityFinding[] {
  if (targets === null) return [];
  const assertions = lines.filter((l) => isAssertion(l.text, python));
  if (assertions.length === 0) return [];
  // All-absence is VAC-003's to report.
  if (assertions.every((l) => isAbsence(l.text, python))) return [];
  const subjects = assertions.map((l) => presenceSubject(l.text, python));
  if (subjects.some((s) => s === null)) return [];

  const bindings = bodyBindings(lines, python);
  if (bindings.some((b) => !balanced(b.rhs))) return [];
  // The body's own names are removed first -- `closeOverLocals` over-attributes
  // them (see `bodyBindings`) -- then re-derived here from their real RHS, to a
  // fixpoint so `const r = save(); const s = r;` still reaches.
  const bound = new Set(bindings.map((b) => b.name));
  const reaching = new Set([...targets].filter((t) => !bound.has(t)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const b of bindings) {
      if (reaching.has(b.name) || !mentionsAny(b.rhs, reaching)) continue;
      reaching.add(b.name);
      grew = true;
    }
  }
  const bystander = (name: string) =>
    !reaching.has(name) && bindings.some((b) => b.name === name && b.declared);
  if (!subjects.every((s) => bystander(s!))) return [];
  return [
    mk(
      file,
      assertions[0]!.line,
      'VAC-005',
      'warning',
      block.name,
      `Every assertion is a presence check on \`${subjects[0]}\`, a value the test built itself; it holds whether or not the target ran.`,
      'Assert on what the target returns or changes -- e.g. `expect(target(input)).toEqual(expected)` -- so the test fails when the target is wrong.',
    ),
  ];
}

/** A zero-denominator result that names why it could not measure. */
function unreadable(path: string, reason: string): GateResult<VacuityFinding> {
  return { checked: 0, findings: [], skipped: [{ name: path, reason }] };
}

/**
 * The target set for the `import-inferred` rung, or `null` when there is none.
 *
 * Imports are read from the ORIGINAL source, not the blanked copy: blanking
 * replaces literal CONTENT with spaces, so `from './store.js'` becomes
 * `from '           '` and the leading `.` that marks a first-party module is
 * gone -- which silently collapsed every JS/TS file to "target unresolvable".
 *
 * The cost is that an import written inside a fixture string is read as real.
 * That only ever ADDS names to the target set, which makes VAC-002 quieter,
 * never noisier -- the safe direction for a heuristic-tier rule.
 */
function resolveTargets(
  source: string,
  code: string,
  python: boolean,
  readEach = true,
): TargetInference | null {
  let callbacks: Span[] = [];
  const direct = importedTargets(source, python);
  const decls = localDecls(code, python);
  if (!python) {
    const paths = scriptPathNames(source, decls);
    for (const n of subprocessScriptHandles(source, code, decls)) direct.add(n);
    for (const n of outOfBandHandles(source, decls, paths)) direct.add(n);
    if (readEach) callbacks = eachParameterHandles(code, decls, direct);
    bindAliases(decls, direct);
    const assigns = pendingAssigns(code, decls);
    for (const n of outOfBandHandles(source, assigns, paths)) direct.add(n);
    decls.push(...reachingAssigns(assigns, direct));
    bindHookWired(code, decls, direct);
  }
  if (direct.size === 0) return null;
  return {
    decls,
    types: python ? new Set() : inlineTypeNames(source),
    ...reachOf(code, decls, direct, python),
    callbacks,
    outside:
      callbacks.length > 0 ? resolveTargets(source, code, python, false) : null,
  };
}

/** What a `@covers` symbol means to one test: see {@link annotatedTargets}. */
type AnnotatedLookup = (symbol: string, block: TestBlock) => AnnotatedTarget;

/**
 * A lookup from a `@covers` symbol to the names that stand for it.
 *
 * Only declarations OUTSIDE every test are followed for the file-wide part. A
 * `const res = POST()` inside one test would otherwise make `res` a stand-in for
 * `POST` in all of them, and this rung may block a promotion on its answer. A
 * test's own declarations are added for that test alone.
 *
 * No import is needed: the author named the target, so a file that imports it
 * through a path alias is read like any other.
 */
function annotatedTargets(
  code: string,
  blocks: TestBlock[],
  python: boolean,
): AnnotatedLookup {
  let file: { spans: Map<TestBlock, Span>; decls: LocalDecl[] } | null = null;
  const read = () => {
    const spans = new Map<TestBlock, Span>();
    const { parens } = python ? { parens: new Map() } : scanStructure(code);
    for (const b of blocks) spans.set(b, [b.bodyStart, testEnd(b, parens)]);
    return { spans, decls: localDecls(code, python) };
  };
  const cache = new Map<string, FileReach>();

  return (symbol, block) => {
    const { spans, decls } = (file ??= read());
    const inTest = (at: number) =>
      [...spans.values()].some(([from, to]) => at >= from && at < to);
    let reach = cache.get(symbol);
    if (reach === undefined) {
      const shared = python ? decls : decls.filter((d) => !inTest(d.start));
      reach = readFileReach(symbol, code, shared, python, inTest);
      cache.set(symbol, reach);
    }
    const [from, to] = spans.get(block) ?? [block.bodyStart, block.bodyStart];
    const inEach = reach.callbacks.some(([a, b]) => a < from && from < b);
    return {
      symbol,
      shared: reach.shared,
      own: python ? [] : decls.filter((d) => d.start >= from && d.start < to),
      reach: inEach ? reach.each : reach.plain,
      root: reach.root,
    };
  };
}

/** One symbol's reach through the file; `each` holds inside a bound `.each`. */
interface FileReach {
  shared: LocalDecl[];
  plain: TargetReach;
  root: Set<string>;
  each: TargetReach;
  callbacks: Span[];
}

function readFileReach(
  symbol: string,
  code: string,
  declared: LocalDecl[],
  python: boolean,
  inTest: (at: number) => boolean,
): FileReach {
  const root = symbol.split('.')[0]!;
  const assigns = python ? [] : pendingAssigns(code, declared);
  const reachFrom = (direct: Set<string>): TargetReach => {
    const decls = [...declared];
    if (!python) {
      bindAliases(decls, direct);
      decls.push(...reachingAssigns(assigns, direct));
      bindHookWired(code, decls, direct);
    }
    return reachOf(code, decls, direct, python);
  };
  const names = () =>
    new Set([symbol, ...destructuredMember(code, symbol, inTest)]);
  const plain = reachFrom(names());
  const rootReach = root === symbol ? plain : reachFrom(new Set([root]));
  const out: FileReach = {
    shared: [...declared, ...assigns],
    plain,
    root: rootReach.reaching,
    each: plain,
    callbacks: [],
  };
  if (python) return out;
  const eachNames = names();
  out.callbacks = eachParameterHandles(code, declared, eachNames);
  if (out.callbacks.length > 0) out.each = reachFrom(eachNames);
  return out;
}

/** {@link dataSubjectReader} for one file, built on first use. */
function dataSubjects(
  source: string,
  code: string,
  blocks: TestBlock[],
): (block: TestBlock) => boolean {
  let read: ((block: TestBlock) => boolean) | null = null;
  const build = () => {
    const { parens } = scanStructure(code);
    const spans = blocks.map((b): Span => [b.bodyStart, testEnd(b, parens)]);
    const shared = localDecls(code, false).filter(
      (d) => !spans.some(([from, to]) => d.start >= from && d.start < to),
    );
    const reads = dataSubjectReader(source, code, shared);
    // From `declStart`, so an `.each(TABLE)` head counts as part of the test.
    return (b: TestBlock) => reads(b.declStart, testEnd(b, parens));
  };
  return (block) => (read ??= build())(block);
}

/** One past the test's own closing `)`; its `body` runs on to the next test. */
function testEnd(block: TestBlock, parens: Map<number, number>): number {
  let end = block.bodyStart + block.body.length;
  for (const [open, close] of parens) {
    if (open < block.declStart || open >= block.bodyStart) continue;
    if (close >= block.bodyStart && close < end) end = close;
  }
  return end;
}

/** An `.each` parameter is a target only inside its own callback (#1231). */
function inferenceAt(
  inference: TargetInference | null,
  at: number,
): TargetInference | null {
  const outside = inference?.outside ?? null;
  if (inference === null || outside === null) return inference;
  return inference.callbacks.some(([from, to]) => from < at && at < to)
    ? inference
    : outside;
}

/**
 * `describe.each(TABLE)('%s', (_name, mod) => ...)`: the callback parameters
 * that receive a direct target from the table (#1751).
 *
 * `string-literals.test.ts` runs one suite over two namespace-imported copies
 * this way, and every test reached them only through `mod` -- 33 VAC-002
 * findings in one file. For an array-of-arrays table a parameter is bound only
 * when its COLUMN names a target, so `_name` (a label) stays a bystander; any
 * other table shape whose text names a target binds every parameter. Adds the
 * names to `direct` and returns the span of each callback that binds one.
 */
function eachParameterHandles(
  code: string,
  decls: LocalDecl[],
  direct: Set<string>,
): Span[] {
  const names = new Set<string>();
  const spans: Span[] = [];
  const { parens } = scanStructure(code);
  for (const { table: call, end } of chainedHeads(code, parens)) {
    if (call === undefined) continue;
    const { method, open } = call;
    const arg = code.slice(open + 1, call.end - 1).trim();
    // `describe.each(ROWS)`: read the nearest `ROWS` above the call (#1231).
    const rows = decls.filter((d) => d.start < open && d.names.includes(arg));
    const table = rows.at(-1)?.body ?? arg;
    if (!mentionsAny(table, direct)) continue;
    const params = eachCallbackParameters(code, end);
    for (const p of targetParameters(method, params, table, direct))
      for (const n of parameterNames(p)) names.add(n);
    const callback = code.indexOf('(', end);
    spans.push([callback, parens.get(callback) ?? code.length]);
  }
  for (const n of names) direct.add(n);
  return spans;
}

/** The callback parameters, or parts of one, that receive a target. */
function targetParameters(
  method: string,
  params: string[],
  table: string,
  direct: Set<string>,
): string[] {
  let bound = params;
  if (method === 'for') {
    // `.for` passes the row unspread, then the test context (#1703).
    const row = params[0] ?? '';
    const cells = /^\[([^\]]*)\]/.exec(row);
    if (cells === null) return [row];
    bound = splitTopLevel(cells[1]!);
  }
  const columns = targetColumns(table, direct);
  return bound.filter((_, i) => columns === null || columns.has(i));
}

/** The parameter list of the callback after the head ending at `end`. */
function eachCallbackParameters(code: string, end: number): string[] {
  const cb = code.slice(end, end + 400).match(EACH_CALLBACK);
  return splitTopLevel(cb?.[1] ?? cb?.[2] ?? cb?.[3] ?? '');
}

/** The `(title, callback)` that follows the table: the callback's parameters. */
const EACH_CALLBACK =
  /^\s*\([^,]*,\s*(?:async\s+)?(?:function\s*[\w$]*\s*\(([^)]*)\)|\(([^)]*)\)\s*=>|([A-Za-z_$][\w$]*)\s*=>)/;

/** Columns of an array-of-arrays table naming a target; `null` for any other shape. */
function targetColumns(table: string, direct: Set<string>): Set<number> | null {
  // A comment above the first row, or `as const`, must not hide the rows.
  const t = table
    .replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')
    .replace(/\]\s*(?:as|satisfies)\b[^\]]*$/, ']')
    .trim();
  if (!t.startsWith('[') || !t.endsWith(']')) return null;
  const rows = splitTopLevel(t.slice(1, -1)).filter((r) => r !== '');
  if (!rows.every((r) => r.startsWith('['))) return new Set([0]);
  const columns = new Set<number>();
  for (const row of rows) {
    splitTopLevel(row.slice(1, -1)).forEach((cell, i) => {
      if (mentionsAny(cell, direct)) columns.add(i);
    });
  }
  return columns;
}

/** `s` split on its depth-0 commas, each piece trimmed. */
function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i]!;
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) {
      parts.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(s.slice(from).trim());
  return parts;
}

/** The names one parameter binds: `mod`, `mod: T`, `{ a, b: c }`, `...rest`. */
function parameterNames(param: string): string[] {
  const p = param.trim();
  const pattern = /^[{[]([^}\]]*)[}\]]/.exec(p);
  const pieces = pattern ? pattern[1]!.split(',') : [p.split(/[:=]/)[0]!];
  return pieces
    .map((raw) =>
      raw
        .split('=')[0]!
        .split(':')
        .pop()!
        .trim()
        .replace(/^\.\.\./, ''),
    )
    .filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));
}

/**
 * The `import-inferred` target, at the grains its two consumers need.
 *
 * VAC-003/VAC-005 ask "does this assertion observe anything reaching the
 * target" and keep the full fixpoint `reaching`. VAC-002 asks "did this test
 * invoke the target", and #1170 fixed its answer at ONE helper level, so it
 * reads `direct` and `oneLevel` and treats the rest of `reaching` -- and any
 * `unresolved` helper -- as an abstention.
 */
interface TargetInference extends TargetReach {
  decls: LocalDecl[];
  /** Names imported inline as types (#1366); never a runtime target. */
  types: Set<string>;
  /** `.each` callbacks binding a target; `outside` is the reading without them. */
  callbacks: Span[];
  outside: TargetInference | null;
}

/**
 * The `@covers` symbols declared above `block`, in order, each once.
 *
 * The annotation is read from the run of comment lines ATTACHED to the
 * declaration -- the lines directly above it that are comments, blanks, or (in
 * Python) decorators -- plus the declaration line itself up to the name. The
 * run stops at the first line of code, which is how a previous test's
 * annotation is kept out: its declaration, or at least its closing line, sits
 * between the two.
 *
 * Three bugs lived in earlier versions:
 *
 * - A blind 400-character look-back reached over the PREVIOUS test and its
 *   annotation -- a FALSE BLOCK, since `annotated` is the one vacuity fidelity
 *   allowed to block a promotion.
 * - The fix for that floored the window at the end of the previous test's body.
 *   But a body runs to the NEXT declaration, so the comment above this test was
 *   inside the previous body and never read: every annotation after a file's
 *   first was dropped (#1232) -- a FALSE GREEN, because a wrong `@covers` went
 *   unchecked. Body boundaries are shared with LINT-006 and the test inventory,
 *   so the window changed rather than the boundary.
 * - Only the match nearest the declaration was kept, so a wrong tag above a
 *   right one went unchecked (#1986). Every tag in the run is returned.
 *
 * A multi-line decorator (`@pytest.mark.parametrize(` over several lines) ends
 * the run early, so an annotation above one is not read: the test falls back to
 * import inference, which is the pre-annotation behaviour, not a false block.
 */
function annotationsFor(
  code: string,
  block: TestBlock,
  python: boolean,
): string[] {
  // Not `bodyStart`: a wrapped title or an `.each` table puts that lines below
  // the keyword, and the walk would stop there as code (#1703).
  let from = code.lastIndexOf('\n', block.declStart - 1) + 1;
  while (from > 0) {
    // Search a slice, not `lastIndexOf('\n', from - 2)`: at `from === 1` that
    // index is -1, which `lastIndexOf` clamps to 0 -- so a file opening with a
    // blank line found its own leading `\n`, `above` stayed 1, and the walk
    // never advanced (a hang on any file whose first line is empty).
    const above = code.slice(0, from - 1).lastIndexOf('\n') + 1;
    if (!attachesToDeclaration(code.slice(above, from - 1), python)) break;
    from = above;
  }
  const window = code.slice(from, block.bodyStart);
  return [...new Set([...window.matchAll(COVERS_PRAGMA)].map((m) => m[1]!))];
}

/** Can `line` sit between a test's annotation and its declaration? */
function attachesToDeclaration(line: string, python: boolean): boolean {
  const s = line.trim();
  if (s === '' || isComment(s, python)) return true;
  // Walking UP through a `/** ... */` block meets its `*` lines before its
  // opener, so the walk cannot know the block is open; a leading `*` is the
  // one signal it has (#1704 moved that rule here from the comment model).
  return python ? s.startsWith('@') : s.startsWith('*');
}

const SKIP_REASON =
  'declared skipped (.skip, xit/xtest, or inside describe.skip/xdescribe): it never runs, so it cannot pass vacuously (LINT-006 exempts it too)';

/**
 * All but skipped blocks (#1669; every skip form since #1686): those never
 * run, so they cannot pass vacuously, but they are not checked clean either --
 * each is recorded in `skipped`, so a file of only skipped tests abstains
 * instead of passing.
 */
function runnableBlocks(
  blocks: TestBlock[],
  path: string,
  skipped: SkipEntry[],
): TestBlock[] {
  for (const b of blocks) {
    if (b.skipped)
      skipped.push({ name: skipLabel('VAC', path, b), reason: SKIP_REASON });
  }
  return blocks.filter((b) => !b.skipped);
}

/** The VAC-003 sibling search over this file's runnable JS/TS tests. */
function siblingsOf(ctx: ScanContext, runnable: TestBlock[]): SiblingFinder {
  return siblingFinder(ctx.code, runnable, ctx.inference, (b) =>
    codeLines(bodyLines(ctx.code, ctx.source, b), false).map((l) => l.text),
  );
}

/**
 * Scan one test file for vacuous tests.
 *
 * `checked` counts the tests actually analysed. A file no ruleset can parse
 * yields `checked: 0` plus a skip entry, never an empty finding list that reads
 * as clean.
 */
export function scanVacuity(path: string): VacuityResult {
  const framework = frameworkForPath(path);
  if (framework === null) {
    return unreadable(
      path,
      'no ruleset parses this extension, so a clean result would be meaningless',
    );
  }
  const python = framework === 'pytest';
  const read = readTestSource(path, python);
  if (!read.ok) return unreadable(path, read.reason);
  const { source, code } = read;
  const blocks = enumerateTests(code, source, python);
  const inference = resolveTargets(source, code, python);

  const skipped: SkipEntry[] = [];
  const ctx: ScanContext = {
    code,
    source,
    path,
    python,
    inference,
    driverImport: !python && importsBrowserDriver(source),
    testkitOnly:
      !python &&
      inference !== null &&
      onlyTestkitTargets(source, inference.direct),
    sourceLines: source.split('\n'),
    helperAbstentions: [],
    annotated: annotatedTargets(code, blocks, python),
    dataSubject: python ? () => false : dataSubjects(source, code, blocks),
    siblings: () => false, // Python is not covered by the sibling rule
  };
  const runnable = runnableBlocks(blocks, path, skipped);
  if (!python) ctx.siblings = siblingsOf(ctx, runnable);
  const findings = scanAllBlocks(ctx, runnable, skipped);
  skipped.push(...ctx.helperAbstentions);

  const result: VacuityResult = {
    checked: runnable.length,
    findings,
  };
  if (skipped.length > 0) result.skipped = skipped;
  if (ctx.helperAbstentions.length > 0)
    result.helperAbstained = ctx.helperAbstentions.length;
  return result;
}

/**
 * A vacuity scan: the shared gate result, plus the one count only this scanner
 * has.
 *
 * `helperAbstained` counts the tests whose VAC-002 verdict abstained because
 * the target sat more than one same-file helper deep, or behind a helper whose
 * body could not be resolved (#1170). Each one is ALSO a `skipped` entry, so
 * every surface that renders skips discloses it; the count exists so a report
 * can say how many without parsing reasons. Absent means zero.
 */
export interface VacuityResult extends GateResult<VacuityFinding> {
  helperAbstained?: number;
}

/**
 * The scan's outcome, for both of cassandra's CLIs. A skip is per RULE, so a
 * test can be counted in `checked` with a check it never got: "All 25 passed"
 * over 9 of those read as a full pass (the proof-first pilot). A clean scan is
 * "no findings", never "passed": this reads tests and does not run them.
 *
 * `suffix` is how the caller renders the skips, when not one by one.
 */
export function vacuityOutcome(
  result: GateResult<VacuityFinding>,
  suffix: string = skippedSuffix(result.skipped),
): GateOutcome {
  const { checked, findings, skipped = [] } = result;
  const outcome = gateOutcome({ checked, findings }, 'advisory', {
    noun: 'test(s)',
  });
  const clean = !outcome.abstained && findings.length === 0;
  const caveat = skipped.length > 0 ? ', but not every check ran' : '';
  const headline = clean
    ? `No findings in ${checked} test(s)${caveat}`
    : outcome.summaryLine;
  return { ...outcome, summaryLine: headline + suffix };
}

/** The invariants every block in one file shares. */
interface ScanContext {
  code: string;
  /**
   * The unblanked text. Blanking is offset-preserving, so a block's raw body is
   * the same slice -- needed by {@link reachesOutOfBandTarget}, whose evidence
   * is a string literal.
   */
  source: string;
  path: string;
  python: boolean;
  inference: TargetInference | null;
  /** What a `@covers` symbol means to one test (#1982, #1986). */
  annotated: AnnotatedLookup;
  /** Is this test's subject a tracked file rather than code (#1231)? */
  dataSubject: (block: TestBlock) => boolean;
  /** Does another test in the same describe prove the target runs (#1363)? */
  siblings: SiblingFinder;
  /** VAC-002 helper abstentions, merged into `skipped` and counted (#1170). */
  helperAbstentions: SkipEntry[];
  /** The file imports a browser-driver package (#971). */
  driverImport: boolean;
  /** Every inferred target came from a testkit import (#1751). */
  testkitOnly: boolean;
  /** `source` by line, for reading a test's declaration signature. */
  sourceLines: string[];
}

/** Is `block` a browser-driver test -- by file import, or by fixture (#971)? */
function inE2EContext(ctx: ScanContext, block: TestBlock): boolean {
  if (ctx.driverImport) return true;
  return (
    !ctx.python && declaresDriverFixture(ctx.sourceLines[block.line - 1] ?? '')
  );
}

function scanAllBlocks(
  ctx: ScanContext,
  blocks: TestBlock[],
  skipped: SkipEntry[],
): VacuityFinding[] {
  const findings: VacuityFinding[] = [];
  for (const block of blocks) {
    const covers = annotationsFor(ctx.code, block, ctx.python);
    const inferred = covers.length === 0;
    const outOfBand =
      !ctx.python &&
      inferred &&
      reachesOutOfBandTarget(
        ctx.source.slice(block.bodyStart, block.bodyStart + block.body.length),
      );
    if (inferred && ctx.inference === null) {
      // Both target-dependent rules go dark together, and both say so. VAC-003
      // asks "does any assertion observe the target", which is unanswerable
      // without a target -- so it abstains rather than falling back to the
      // 254-false-positive version of itself.
      //
      // An out-of-band reach answers VAC-002 (the test DOES invoke first-party
      // code) but not VAC-003, which needs a SYMBOL to ask "did an assertion
      // observe it". So the skip narrows rather than disappearing: reporting
      // both as dark would overstate the gap, dropping it entirely would hide a
      // real one, and #705 is explicit that a suppressed inference and a passing
      // check must not look alike.
      skipped.push({
        name: skipLabel(
          outOfBand ? 'VAC-003' : 'VAC-002/VAC-003',
          ctx.path,
          block,
        ),
        reason: outOfBand
          ? 'target reached out of band (subprocess or bare dynamic import), so VAC-002 is answered but no symbol exists for absence-only to observe'
          : 'target unresolvable: no @covers annotation and no first-party import to infer from',
      });
    }
    const blockFindings = divertTestkitInferred(
      scanBlock(ctx, block, covers, skipped, outOfBand),
      ctx.testkitOnly && inferred,
      skipLabel('VAC-002/VAC-003', ctx.path, block),
      skipped,
    );
    const kept = divertE2EInferred(
      blockFindings,
      inE2EContext(ctx, block),
      skipLabel('VAC-002', ctx.path, block),
      skipped,
    );
    findings.push(
      ...divertDataSubject(
        kept,
        () => ctx.dataSubject(block),
        skipLabel('VAC-002/VAC-003', ctx.path, block),
        skipped,
      ),
    );
  }
  return findings;
}

const TESTKIT_ONLY_REASON =
  'the only first-party import is a testkit, which is test plumbing rather than the code under test, so the inferred target says nothing; add // @covers <symbol> to check this test';

/**
 * In a testkit-only file (see {@link onlyTestkitTargets}), move the findings
 * that rest on the inferred target -- VAC-002, VAC-003, VAC-005 -- into
 * `skipped`. VAC-001 needs no target and stays.
 */
function divertTestkitInferred(
  findings: VacuityFinding[],
  testkitOnly: boolean,
  label: string,
  skipped: SkipEntry[],
): VacuityFinding[] {
  if (!testkitOnly) return findings;
  const kept = findings.filter((f) => f.rule === 'VAC-001');
  if (kept.length < findings.length)
    skipped.push({ name: label, reason: TESTKIT_ONLY_REASON });
  return kept;
}
