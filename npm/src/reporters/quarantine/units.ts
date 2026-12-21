// Parked units in the quarantine ledger (#1323): a row with `unit` quarantines
// a Postman collection or Maestro flow moved into a quarantine folder, not a
// marker in a test file. Kept apart from quarantine.ts so the rules a unit row
// follows (which rows are units, where its file is looked for, what the
// summary says about it) sit in one place.
import * as fs from "node:fs";
import * as path from "node:path";

/** The ledger fields a unit rule reads. */
export interface UnitRow {
  test: string;
  file: string;
  kind: string;
  /** `collection` or `flow` when the row quarantines a parked suite. */
  unit?: string;
}

/**
 * The unit kinds katana writes, this package's one copy of the list. Any other
 * `unit` (a typo, '') is an ordinary row: its file must match, and it is never
 * "not run" (D7, from the security review).
 */
const UNITS: readonly string[] = ["collection", "flow"];
export const isUnit = (row: UnitRow) => typeof row.unit === "string" && UNITS.includes(row.unit);

export const named = (row: UnitRow) => `${row.file} › ${row.test}`;

/**
 * A code test file's extension. Newman and Maestro results carry a JUnit
 * report's path; a unit row tagging a result from one of these was most likely
 * meant as an ordinary row, so the summary names it (the tag stays).
 */
const CODE_TEST_FILE = /\.(?:[cm]?js|jsx|tsx?|py|php)$/;

/** `file › test in <result file>` when a unit row tagged a code test file's result, else null. */
export function suspectMatch(row: UnitRow, testFile: string): string | null {
  return isUnit(row) && CODE_TEST_FILE.test(testFile) ? `${named(row)} in ${testFile}` : null;
}

/**
 * D4 matches a unit row by title in any file, so an over-broad name can tag
 * many results; it still does, and the summary names it (D7).
 */
export function wideMatches(used: Map<UnitRow, number>): string[] {
  return [...used].filter(([row, n]) => isUnit(row) && n > 1).map(([row, n]) => `${named(row)} (${n} results)`);
}

/**
 * The checkout the ledger belongs to: the nearest directory at or above it
 * holding a `.git`, the same checkout test the reader lookup uses (#1588). Null
 * when there is none; a root is never guessed (D7).
 */
function repoRootOf(ledger: string): string | null {
  for (let dir = path.dirname(path.resolve(ledger)); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * Where a unit row's `file` may be relative to: the directory holding the
 * ledger's `.canary` first (a monorepo package katana ran in), then the
 * checkout root. Both bound by the checkout; null when there is none.
 */
export function unitRootsOf(ledger: string): string[] | null {
  const root = repoRootOf(ledger);
  if (root === null) return null;
  const dir = path.dirname(path.resolve(ledger));
  const pkg = path.basename(dir) === ".canary" ? path.dirname(dir) : null;
  return pkg !== null && pkg !== root && inside(root, pkg) ? [pkg, root] : [root];
}

/** `abs` is strictly inside `root`. `..fixtures` is a name, not a climb. */
function inside(root: string, abs: string): boolean {
  const rel = path.relative(root, abs);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** A row's file is on disk inside one of `roots`; an absolute or climbing path never is. */
function parkedOnDisk(roots: string[], file: string): boolean {
  if (path.isAbsolute(file)) return false;
  return roots.some((root) => {
    const abs = path.resolve(root, file);
    return inside(root, abs) && fs.existsSync(abs); // every root is inside the checkout
  });
}

const NO_ROOT = "no repository root (a .git) above the ledger, so a unit row's file cannot be checked";

/**
 * Rows nothing matched, removed rows aside: a unit row is "not run" only while
 * its parked file is still on disk; a row whose file is gone stays unmatched,
 * so a stale row stays visible.
 */
export function splitUnmatched(left: UnitRow[], roots: string[] | null) {
  const live = left.filter((row) => row.kind !== "removed");
  const notRun = live.filter((row) => isUnit(row) && roots !== null && parkedOnDisk(roots, row.file));
  const rootWhy = roots === null && live.some(isUnit) ? NO_ROOT : undefined;
  return { unmatched: live.filter((row) => !notRun.includes(row)).map(named), notRun: notRun.map(named), rootWhy };
}

/** The unit parts of a summary, in the order they are printed. */
export interface UnitReport {
  /** `file › test` of each unit row nothing matched whose file is on disk: parked, so it never ran. */
  notRun: string[];
  /** Why unit rows could not be checked against the disk; absent when they could. */
  rootWhy?: string;
  /** `file › test (n results)` of each unit row that tagged more than one result. */
  wideMatches: string[];
  /** `file › test in <result file>` of each unit row that tagged a result from a code test file. */
  suspects: string[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function unitSummaryParts(report: UnitReport): string[] {
  const parts: string[] = [];
  if (report.notRun.length) {
    parts.push(`${plural(report.notRun.length, "unit")} quarantined, not run: ${report.notRun.join(", ")}`);
  }
  if (report.rootWhy) parts.push(report.rootWhy);
  if (report.wideMatches.length) {
    parts.push(`${plural(report.wideMatches.length, "unit row")} matched more than one result: ${report.wideMatches.join(", ")}`);
  }
  if (report.suspects.length) {
    parts.push(`${plural(report.suspects.length, "unit row")} matched a result in a code test file (suspect): ${report.suspects.join(", ")}`);
  }
  return parts;
}
