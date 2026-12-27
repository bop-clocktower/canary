/** Bounded runner output parsing and execution for MCP `canary__run_tests`. */

import { stripVTControlCharacters } from 'node:util';

import { CanaryTestExecutor } from './executor.js';

type Tail = { lines: string[]; truncated: boolean };
type RunResult = Record<string, unknown>;
type RowFn = (row: string, raw: string) => boolean;

const MAX_TAIL = 32_768;
const MAX_LINE = 1024;
const PYTEST_IN_RE =
  /(?<![ \t])[ \t]+in[ \t]+\d+(?:\.\d+)?s(?:[ \t]+\(\d+:\d{2}:\d{2}\))?$/;
const VITEST_ERR = /^Errors[ \t]+(\d+)[ \t]+errors?$/;
const JEST_SKIP = /^(?:Snapshots:?[ \t]|Time:[ \t]|Ran all test suites\b)/;
const PW_ROW =
  /^(\d+[ \t]+(?:passed|failed|skipped|interrupted|did not run|flaky))(?:[ \t]+\([\d.hms ]+\))?$/;

const BUCKETS = {
  passed: ['passed'],
  failed: ['failed'],
  other: ['flaky', 'xpassed', 'xfailed'],
  skipped: ['skipped', 'todo', 'pending'],
  errors: ['error', 'errors', 'interrupted'],
  deselected: ['deselected'],
  'did not run': ['did not run'],
  ignored: ['total', 'rerun', 'reruns', 'warning', 'warnings'],
};
type Key = keyof typeof BUCKETS;
type Counts = Record<Key, number>;

const KEYS = Object.keys(BUCKETS) as Key[];
const ZERO = Object.fromEntries(KEYS.map((k) => [k, 0])) as Counts;
const executedOf = (c: Counts) => c.passed + c.failed + c.other;

const safeInt = (n: number) => (Number.isSafeInteger(n) ? n : null);
const vitestErr = (s = '') => safeInt(Number(VITEST_ERR.exec(s.trim())?.[1]));

// Only accept a complete test summary; progress messages do not count.
function tally(tokens: string[], errors = 0): Counts | null {
  const counts = { ...ZERO, errors };
  let measured = false;
  for (const token of tokens) {
    const match = /^(\d+)[ \t]+([a-z]+(?: [a-z]+)*)$/.exec(token.trim());
    if (!match) return null;
    const count = safeInt(Number(match[1]));
    const key = KEYS.find((k) => BUCKETS[k].includes(match[2]!));
    if (count === null || !key) return null;
    counts[key] += count;
    if (key !== 'ignored') measured = true;
  }
  return measured ? counts : null;
}

// Bound the stream before VT stripping. Stop at the first oversized line from the end.
function tailLines(text: string): Tail {
  let truncated = text.length > MAX_TAIL;
  if (truncated) {
    const cut = text.length - MAX_TAIL;
    const from = text[cut - 1] === '\n' ? cut : text.indexOf('\n', cut) + 1;
    text = from ? text.slice(from) : '';
  }
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/).reverse()) {
    if (raw.length > MAX_LINE) {
      // An indented test title, a count or an ANSI prefix can hide part
      // of the Playwright footer. Plain unindented log text ends it.
      truncated = /^[ \t\d\u001b]/.test(raw);
      break;
    }
    const clean = stripVTControlCharacters(raw);
    if (clean.trim()) lines.push(clean);
  }
  return { lines, truncated };
}

function footerRow(lines: string[], skip: RegExp, on?: RowFn): string | null {
  for (const raw of lines) {
    const row = raw.trim();
    if (!skip.test(row) && !on?.(row, raw)) return row;
  }
  return null;
}

function parsePytest(last: string): Counts | null {
  let end = last.length;
  while (end > 0 && last[end - 1] === '=') end--;
  const body = last.slice(0, end).trimEnd();
  const text = body.replace(/^=+[ \t]*/, '').replace(PYTEST_IN_RE, '');
  if (text === 'no tests ran') return { ...ZERO };
  if (text === last && !/^\d+[ \t]+\w+,/.test(last)) return null;
  return tally(text.split(','));
}

function parseVitestTests(row: string, errors: number): Counts | null {
  const body = row.replace(/^Tests[ \t]+/, '');
  if (body === row) return null;
  if (body === 'no tests') return { ...ZERO, errors };
  const m = /(?<![ \t])[ \t]+\((\d+)\)$/.exec(body);
  const total = safeInt(Number(m?.[1]));
  if (!m || total === null) return null;
  const c = tally(body.slice(0, m.index).split('|'), errors);
  return c && executedOf(c) + c.skipped === total ? c : null;
}

function parseVitest(lines: string[]): Counts | null {
  let errors = 0;
  const skip = /^(?:Start at[ \t]|Duration[ \t]|Snapshots:?[ \t])/;
  const row = footerRow(lines, skip, (r) => {
    const n = vitestErr(r);
    if (n !== null) errors = n;
    return n !== null;
  });
  return row ? parseVitestTests(row, errors) : null;
}

// Playwright can interleave failed test names with its multi-line status footer.
function parsePlaywright({ lines, truncated }: Tail): Counts | null {
  const statuses: string[] = [];
  const skip = /^(?:To open last HTML report run:|npx playwright show-report)/;
  const boundary = footerRow(lines, skip, (row, raw) => {
    if (/^[ \t]{4}/.test(raw) && /[ \t]›[ \t]|:\d+:\d+/.test(raw)) return true;
    const match = PW_ROW.exec(row);
    if (match) statuses.push(match[1]!);
    return Boolean(match);
  });
  return truncated && boundary === null ? null : tally(statuses);
}

function parseSummary(tail: Tail): Counts | null {
  const { lines } = tail;
  if (!lines.length) return null;
  const hit = parsePytest(lines[0]!.trim()) ?? parseVitest(lines);
  if (hit) return hit;
  const row = footerRow(lines, JEST_SKIP);
  if (row?.startsWith('Tests:')) return tally(row.slice(6).split(','));
  return parsePlaywright(tail);
}

function abstentionReason(c: Counts): string {
  const keys = ['skipped', 'deselected', 'did not run'] as const;
  const parts = keys.flatMap((k) => (c[k] ? [`${c[k]} ${k}`] : []));
  return `0 tests executed (${parts.join(', ') || 'no tests ran'})`;
}

function isRunnerError(c: Counts | null, errors: number | null, code: number) {
  if (errors) return true;
  if (!c) return code !== 0;
  if (code === 0 || c.failed) return false;
  return !(code === 5 && executedOf(c) === 0 && c.skipped === 0);
}

function toResult(c: Counts | null, code: number, err: number | null) {
  const executed = c ? executedOf(c) : null;
  const errors = c ? c.errors : err;
  const runner_error = isRunnerError(c, errors, code);
  const abstained = executed === 0 && !runner_error;
  return {
    passed: c ? c.passed : null,
    failed: c ? c.failed : null,
    skipped: c ? c.skipped : null,
    executed,
    errors,
    abstained,
    abstention_reason: abstained && c ? abstentionReason(c) : null,
    runner_error,
    exit_code: code,
  };
}

/** Unmeasured failure counts for a test run refused before execution. */
export function refusedRun(error: string): RunResult {
  return { ...toResult(null, 1, null), error };
}

/** Execute a validated test file and return raw output plus bounded counts. */
export function executeRun(file: string, framework: string): RunResult {
  try {
    const [code, out, err] = new CanaryTestExecutor().execute(file, framework);
    const [log, diag] = [tailLines(out), tailLines(err)];
    const counts = parseSummary(log) ?? parseSummary(diag);
    const isError = (line: string) => vitestErr(line) !== null;
    const row = counts ? '' : [...log.lines, ...diag.lines].find(isError);
    return { ...toResult(counts, code, vitestErr(row)), output: out + err };
  } catch (exc) {
    const output = exc instanceof Error ? exc.message : String(exc);
    return { ...toResult(null, 1, null), output };
  }
}
