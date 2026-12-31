/**
 * Is a test's subject a file in the repository rather than code (#1231)?
 *
 * A workflow, a baseline or a manifest test reads the file and asserts on it.
 * Import inference judged it against whatever some OTHER test in the file
 * imports, and reported a correct test as vacuous.
 */

import type { SkipEntry } from './gate-result.js';
import { scanStructure } from './js-literals.js';
import { type LocalDecl, localDecls } from './local-decls.js';
import {
  closeOverLocals,
  mentionsAny,
  unresolvedNames,
} from './target-reach.js';

const READS = [
  'readFileSync',
  'readdirSync',
  'readFile',
  'readdir',
  'globSync',
];

/**
 * A test that builds its own files is exercising code against a fixture, so
 * reading them back says nothing about the repository.
 */
const WRITES = [
  'writeFileSync',
  'appendFileSync',
  'mkdirSync',
  'mkdtempSync',
  'cpSync',
  'copyFileSync',
  'writeFile',
  'mkdir',
  'mkdtemp',
  'rmSync',
];

/** `dir = mkdtempSync(...)`: how a hook hands a test its temp directory. */
const TEMP_DIR_ASSIGN =
  /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?mkdtemp(?:Sync)?\(/g;

/**
 * A mocked `fs` reads nothing from the repository. A partial mock that keeps
 * the real module still can.
 */
const FS_MOCK =
  /\b(?:vi|jest)\.(?:doMock|mock)\(\s*['"`](?:node:)?fs(?:\/promises)?['"`]/;
const KEEPS_REAL = /\b(?:importOriginal|importActual|requireActual)\b/;

/**
 * `git ls-files` / `ls-tree`: the tracked tree as data. Other subcommands are
 * not listed, because a test may run them to act rather than to read. Matched
 * on unblanked text, since the command is a string literal.
 */
const GIT_LISTING =
  /(?<![\w$.])(?:execFileSync|execSync|spawnSync)\(\s*['"`]git(?:['"`]\s*,\s*\[\s*['"`]|\s+)ls-(?:files|tree)\b/;

export const DATA_SUBJECT_REASON =
  'the test reads repository files or git output and names no imported symbol, so the inferred target says nothing; add // @covers <symbol> to check this test';

const contains = (d: LocalDecl, at: number) =>
  at >= d.start && at < d.start + d.body.length;

/**
 * `for (... of allWorkflows()) { cases.push(...) }`: a table built from a read
 * is that read, though its declaration is an empty array. A helper the loop
 * calls fills it just the same.
 */
function filledByReads(
  code: string,
  top: LocalDecl[],
  readers: Set<string>,
): string[] {
  const { parens } = scanStructure(code);
  const names: string[] = [];
  for (const loop of code.matchAll(/(?<![\w$.])for\s*\(/g)) {
    const open = loop.index + loop[0].length - 1;
    const close = parens.get(open);
    if (close === undefined) continue;
    if (!mentionsAny(code.slice(open, close), readers)) continue;
    const body = loopBody(code, close + 1);
    const called = top.filter((d) =>
      d.names.some((n) => mentionsAny(body, new Set([n]))),
    );
    for (const text of [body, ...called.map((d) => d.body)])
      for (const push of text.matchAll(/([A-Za-z_$][\w$]*)\.push\(/g))
        names.push(push[1]!);
  }
  return names;
}

/** The `{ ... }` or single statement starting at or after `from`. */
function loopBody(code: string, from: number): string {
  const open = from + code.slice(from).search(/\S/);
  if (code[open] !== '{') return code.slice(open, code.indexOf(';', open) + 1);
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}' && (depth -= 1) === 0) return code.slice(open, i);
  }
  return code.slice(open);
}

/**
 * A predicate over one test body, given as the span `[from, to)`.
 *
 * `shared` must hold only declarations outside every test. Those nested in a
 * helper are dropped here too: a `const doc` local to one test or helper would
 * otherwise make every other `doc` look like a file read.
 */
export function dataSubjectReader(
  source: string,
  code: string,
  shared: LocalDecl[],
): (from: number, to: number) => boolean {
  if (FS_MOCK.test(source) && !KEEPS_REAL.test(source)) return () => false;
  const top = shared.filter(
    (d) => !shared.some((o) => o !== d && contains(o, d.start)),
  );
  const git = top
    .filter((d) =>
      GIT_LISTING.test(source.slice(d.start, d.start + d.body.length)),
    )
    .flatMap((d) => d.names);
  const seeds = new Set([...READS, ...git]);
  let readers = closeOverLocals(top, seeds);
  for (const name of filledByReads(code, top, readers)) seeds.add(name);
  readers = closeOverLocals(top, seeds);
  const hookSet = unresolvedNames(code, top);
  const tempDirs = [...code.matchAll(TEMP_DIR_ASSIGN)]
    .map((m) => m[1]!)
    .filter((n) => hookSet.has(n));
  const writers = closeOverLocals(top, new Set([...WRITES, ...tempDirs]));
  return (from, to) => {
    const body = code.slice(from, to);
    if (mentionsAny(body, writers)) return false;
    // A name the test declares itself is not the file-level one it shadows.
    const own = new Set(localDecls(body, false).flatMap((d) => d.names));
    const visible = new Set([...readers].filter((n) => !own.has(n)));
    return (
      mentionsAny(body, visible) || GIT_LISTING.test(source.slice(from, to))
    );
  };
}

/**
 * Move the inferred VAC-002 of a data-subject test, and the VAC-003 that rests
 * on the same wrong target, into `skipped`. A test that names an imported
 * symbol draws no VAC-002, so its findings are never touched. `dataSubject` is
 * asked only when there is something to move.
 */
export function divertDataSubject<
  F extends { rule: string; fidelity?: string },
>(
  findings: F[],
  dataSubject: () => boolean,
  label: string,
  skipped: SkipEntry[],
): F[] {
  const inferred = findings.some(
    (f) => f.rule === 'VAC-002' && f.fidelity === 'import-inferred',
  );
  if (!inferred || !dataSubject()) return findings;
  skipped.push({ name: label, reason: DATA_SUBJECT_REASON });
  return findings.filter((f) => f.rule !== 'VAC-002' && f.rule !== 'VAC-003');
}
