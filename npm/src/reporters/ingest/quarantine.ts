// Ingest reporter: quarantine state from the canary-katana ledger (#1321).
//
// The ingest schema has no quarantine field, so the state rides on the tags
// both producers already send: `quarantined`, plus `quarantine:<issue>` when
// the row names one. Only a SKIPPED result the ledger backs is tagged; a skip
// with no row is an unexplained skip, not a quarantine the repo can stand
// behind. Nothing is stored, so release is implicit: drop the row and the
// next push sends no tag.
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { dedupeByFullTitle, tagText, type ResultEntry } from "./payload.js";
import { errText, log, warn } from "./transport.js";

const QUARANTINED_TAG = "quarantined";

/** The ledger fields this module reads; katana's `load()` fills every one. */
export interface LedgerRow {
  test: string;
  file: string;
  kind: string;
  issue: string;
  /** `collection` or `flow` when the row quarantines a parked suite (#1323). */
  unit?: string;
}

export interface QuarantineReport {
  /** Skipped results that got the quarantine tags. */
  tagged: number;
  rows: number;
  /** `file › test` of each non-removed, non-unit row no skipped result matched. */
  unmatched: string[];
  /** `file › test` of each unit row nothing matched whose file is on disk: parked, so it never ran. */
  notRun: string[];
  /** Why unit rows could not be checked against the disk; absent when they could. */
  rootWhy?: string;
  /** `file › test (n results)` of each unit row that tagged more than one result. */
  wideMatches: string[];
  /** `file › test in <result file>` of each unit row that tagged a result from a code test file. */
  suspects: string[];
  /** `removed` rows nothing matched: a deleted test never produces a result. */
  removed: number;
}

const KATANA_LEDGER = ["agents", "skills", "claude-code", "canary-katana", "scripts", "ledger.mjs"];

/**
 * katana's own reader, never a copy: `load()` is also where a v1 `ticket`
 * migrates onto `issue`, so a second parser would drift exactly there. It is
 * `<pkg>/agents/skills` in the published package (staged by build-engine,
 * #757) and `<repo>/agents/skills` in a checkout. A checkout (a `.git` beside
 * the package) tries the repo first: its staged copy is gitignored and goes
 * stale between builds, silently shadowing edits to the source (#1588).
 */
function katanaLedgerModule(): string {
  const pkg = path.resolve(__dirname, "../../..");
  const repo = path.dirname(pkg);
  for (const root of fs.existsSync(path.join(repo, ".git")) ? [repo, pkg] : [pkg, repo]) {
    const candidate = path.join(root, ...KATANA_LEDGER);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("canary-katana's ledger reader (agents/skills/claude-code/canary-katana) is not installed.");
}

/**
 * The ledger's rows, or a throw. katana's `load()` reads a missing file as an
 * empty ledger, which here would turn a typo'd path into "nothing is
 * quarantined", so absence is checked first.
 */
async function loadLedgerRows(file: string): Promise<LedgerRow[]> {
  if (!fs.existsSync(file)) throw new Error(`quarantine ledger ${file} not found.`);
  if (!fs.statSync(file).isFile()) throw new Error(`quarantine ledger ${file} is not a file.`);
  try {
    const katana = (await import(pathToFileURL(katanaLedgerModule()).href)) as {
      load(filePath: string): { entries: LedgerRow[] };
    };
    return katana.load(file).entries;
  } catch (err) {
    throw new Error(`cannot read the quarantine ledger: ${errText(err)}`);
  }
}

/**
 * katana's `(file, test)` identity: `test` is the leaf title, `full_title` ends
 * with it. A unit row (#1323) matches on the title alone: Newman and Maestro
 * results carry the JUnit report's path as their file, never the suite's.
 */
function matches(result: ResultEntry, row: LedgerRow): boolean {
  if (!row.test || (!isUnit(row) && result.test_file !== row.file)) return false;
  return result.full_title === row.test || result.full_title.endsWith(` > ${row.test}`);
}

/**
 * The unit kinds katana writes (#1323), this package's one copy of the list.
 * Any other `unit` (a typo, '') is an ordinary row: its file must match, and it
 * is never "not run" (D7, from the security review).
 */
const UNITS: readonly string[] = ["collection", "flow"];
const isUnit = (row: LedgerRow) => typeof row.unit === "string" && UNITS.includes(row.unit);

const named = (row: LedgerRow) => `${row.file} › ${row.test}`;

/**
 * A code test file's extension. Newman and Maestro results carry a JUnit
 * report's path; a unit row tagging a result from one of these was most likely
 * meant as an ordinary row, so the summary names it (the tag stays).
 */
const CODE_TEST_FILE = /\.(?:[cm]?js|jsx|tsx?|py|php)$/;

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
function unitRootsOf(ledger: string): string[] | null {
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
 * Unit rows nothing matched: "not run" only while the parked file is still on
 * disk; a row whose file is gone stays unmatched, so a stale row stays visible.
 */
function splitUnmatched(left: LedgerRow[], roots: string[] | null) {
  const live = left.filter((row) => row.kind !== "removed");
  const notRun = live.filter((row) => isUnit(row) && roots !== null && parkedOnDisk(roots, row.file));
  const rootWhy = roots === null && live.some(isUnit) ? NO_ROOT : undefined;
  return { unmatched: live.filter((row) => !notRun.includes(row)).map(named), notRun: notRun.map(named), rootWhy };
}

function applyQuarantine(
  results: ResultEntry[],
  rows: LedgerRow[],
  roots: string[] | null,
): { results: ResultEntry[]; report: QuarantineReport } {
  const used = new Map<LedgerRow, number>();
  const suspects = new Set<string>();
  let tagged = 0;
  const out = results.map((r) => {
    if (r.status !== "skipped") return r;
    const hits = rows.filter((row) => matches(r, row));
    if (!hits.length) return r;
    for (const h of hits) used.set(h, (used.get(h) ?? 0) + 1);
    for (const h of hits) if (isUnit(h) && CODE_TEST_FILE.test(r.test_file)) suspects.add(`${named(h)} in ${r.test_file}`);
    tagged += 1;
    // Capped like `reason:` (#1589): a pasted URL or paragraph rides every match.
    // String(): a hand-edited ledger can hold `"issue": 77`, which katana keeps.
    const tickets = hits.map((h) => tagText(String(h.issue))).filter(Boolean).map((issue) => `quarantine:${issue}`);
    return { ...r, tags: [...new Set([...r.tags, QUARANTINED_TAG, ...tickets])] };
  });
  const left = rows.filter((row) => !used.has(row));
  // D4 matches a unit row by title in any file, so an over-broad name can tag
  // many results; it still does, and the summary names it (D7).
  const wideMatches = [...used]
    .filter(([row, n]) => isUnit(row) && n > 1)
    .map(([row, n]) => `${named(row)} (${n} results)`);
  return {
    results: out,
    report: {
      tagged,
      rows: rows.length,
      ...splitUnmatched(left, roots),
      wideMatches,
      suspects: [...suspects],
      removed: left.filter((row) => row.kind === "removed").length,
    },
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line: what was tagged, and every row that matched nothing, by name. */
function quarantineSummary(report: QuarantineReport): string {
  const parts = [`quarantine: ${plural(report.tagged, "skipped result")} tagged from ${plural(report.rows, "ledger row")}`];
  if (report.unmatched.length) {
    parts.push(`${plural(report.unmatched.length, "ledger row")} matched no skipped result: ${report.unmatched.join(", ")}`);
  }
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
  if (report.removed) {
    parts.push(`${plural(report.removed, "removed row")} ${report.removed === 1 ? "has" : "have"} no test to match`);
  }
  return `${parts.join("; ")}.`;
}

/**
 * Load and apply; the results unchanged when no ledger is configured. Throws
 * on a bad ledger. Rows are merged by title FIRST, as buildPayload will: a
 * skip tagged before the merge would keep its tags on a row sent `passed`
 * (one project skipped it, another ran it), a quarantine claim the run
 * contradicts.
 */
export async function quarantineResults(
  ledger: string | null,
  results: ResultEntry[],
): Promise<{ results: ResultEntry[]; summary?: string }> {
  if (!ledger) return { results };
  const applied = applyQuarantine(dedupeByFullTitle(results), await loadLedgerRows(ledger), unitRootsOf(ledger));
  return { results: applied.results, summary: quarantineSummary(applied.report) };
}

/**
 * The reporter's form: a bad ledger warns and the run is pushed untagged, like
 * every other reporter config error, because a reporter must never cost the
 * run its results.
 */
export async function reporterQuarantine(ledger: string | null, results: ResultEntry[]): Promise<ResultEntry[]> {
  try {
    const q = await quarantineResults(ledger, results);
    if (q.summary) log(q.summary);
    return q.results;
  } catch (err) {
    warn(`${errText(err)} Pushing without quarantine tags.`);
    return results;
  }
}
