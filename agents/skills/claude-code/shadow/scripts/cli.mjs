#!/usr/bin/env node
// canary-shadow — differential ("shadow") parity runner.
//
// Runs each case's argv through a `baseline` and a `candidate` command,
// normalizes away irrelevant noise, and diffs exit code + stdout. Prints
// ok / accept / DIVERGE per case; exits non-zero if any un-accepted divergence
// remains. See ../SKILL.md for the methodology and cases.example.json for the
// config shape.
//
// Usage: node cli.mjs --cases <cases.json> [--verbose]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
  logText,
} from '../../../lib/parse-args.mjs';
import { isMain } from '../../../lib/is-main.mjs';
import {
  jsonErrorReason,
  plain,
  systemErrorReason,
  visible,
} from '../../../lib/hardening/output.mjs';

const USAGE =
  'usage: canary-shadow [-h] --cases PATH [--verbose]\n' +
  '\n' +
  'Run each case through a baseline and a candidate command, normalize away\n' +
  'irrelevant noise, and diff exit code + stdout.\n' +
  '\n' +
  'options:\n' +
  '  -h, --help    show this help message and exit\n' +
  '  --cases PATH  cases file describing baseline, candidate, and cases\n' +
  '  --verbose     print a line per matching case, not just divergences\n' +
  '\n' +
  'exit codes: 0 every case matched or was accepted, 1 an un-accepted\n' +
  'divergence remains, 2 usage error (including an unreadable cases file),\n' +
  '3 abstained (no case to compare)';

/**
 * canary-shadow shipped BEFORE the family had a shared contract, and it showed:
 * no `--help`, no unknown-flag rejection, and a usage line naming `cli.mjs`
 * rather than the skill. Nobody noticed, because there was nothing to violate
 * (#479).
 */
export const CLI_SPEC = {
  prog: 'canary-shadow',
  booleans: { '--verbose': 'verbose' },
  values: { '--cases': { key: 'cases' } },
  required: ['--cases'],
};

const parseArgs = createParser(CLI_SPEC);

/** Exit code reserved CLI-wide for "abstained" (ADR 0009, gate-result.ts). */
const EXIT_ABSTAINED = 3;

// #508 convention line, written as escapes so this source stays ASCII (the
// same wording as ts/src/core/gate-result.ts and the other skill CLIs).
const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

/**
 * Why `cfg.cases` cannot be run, or null when it can. A missing key used to
 * crash the loop with a TypeError stack, and a string iterated its characters
 * as cases; both are a malformed input file, so both are usage errors (#1936).
 */
function casesProblem(cfg, casesPath) {
  const where = visible(casesPath);
  if (cfg === null || typeof cfg !== 'object' || !('cases' in cfg)) {
    return `${where} has no "cases" key; add a "cases" array`;
  }
  if (!Array.isArray(cfg.cases)) {
    return `${where}: "cases" must be an array`;
  }
  return null;
}

/**
 * The exit code for a cases file that cannot produce a verdict, or null when
 * it can: a malformed `cases` is a usage error, and an empty one abstains. A
 * parity check that compared zero cases verified nothing, so it must never
 * print the zero-count pass summary it used to print with exit 0 (#1936).
 */
function refuseCases(cfg, casesPath) {
  const problem = casesProblem(cfg, casesPath);
  if (problem) {
    console.error(formatUsageError(CLI_SPEC.prog, problem));
    return EXIT_USAGE;
  }
  if (cfg.cases.length > 0) return null;
  process.stdout.write(
    logText(
      'ABSTAINED: 0 cases -- the cases file lists no case to compare; ' +
        'add cases to its "cases" array.\n' +
        `${ABSTAINED_LINE}\n`,
    ),
  );
  return EXIT_ABSTAINED;
}

// --- built-in normalization masks (name -> {re, replace}). Each records
// whether it fired so the reviewer can see what was hidden. Extend/override per
// project via the cases file's `normalize` list. ---
const MASKS = {
  ansi: { re: /\x1b\[[0-9;]*m/g, replace: '' },
  version: { re: /v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/g, replace: 'vX' },
  timestamp: {
    re: /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g,
    replace: 'TS',
  },
  tmppath: { re: /(?:\/private)?\/(?:var|tmp)\/[^\s"']+/g, replace: 'TMP' },
  sha: { re: /\b[0-9a-f]{7,40}\b/g, replace: 'SHA' },
  runid: { re: /\b(?:run|job)[-_]?\d{3,}\b/gi, replace: 'RUNID' },
};
const DEFAULT_MASKS = ['ansi', 'version', 'timestamp', 'tmppath', 'sha'];

function buildMasks(spec) {
  // spec: array of built-in names and/or {name, pattern, flags?, replace}
  const list = [];
  for (const m of spec ?? DEFAULT_MASKS) {
    if (typeof m === 'string') {
      if (!MASKS[m]) throw new Error(`unknown built-in mask: ${m}`);
      list.push({ name: m, ...MASKS[m] });
    } else {
      list.push({
        name: m.name ?? m.pattern,
        re: new RegExp(m.pattern, m.flags ?? 'g'),
        replace: m.replace ?? '',
      });
    }
  }
  return list;
}

function normalize(text, masks, fired) {
  let out = text;
  for (const m of masks) {
    if (m.re.test(out)) fired.add(m.name);
    m.re.lastIndex = 0;
    out = out.replace(m.re, m.replace);
  }
  return out.replace(/[ \t]+$/gm, '').trim();
}

function run(cmd, argv, cwd, env) {
  const r = spawnSync(cmd[0], [...cmd.slice(1), ...argv], {
    cwd,
    env: { ...process.env, NO_COLOR: '1', ...env },
    encoding: 'utf-8',
    maxBuffer: Infinity,
    timeout: 120_000,
  });
  return {
    code: r.status ?? 1,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
  };
}

function unifiedDiff(a, b, max = 30) {
  const A = a.split('\n');
  const B = b.split('\n');
  // minimal LCS-free line diff: good enough for review, keeps the runner small.
  const out = [];
  const bSet = new Set(B);
  const aSet = new Set(A);
  for (const line of A) if (!bSet.has(line)) out.push('- ' + line);
  for (const line of B) if (!aSet.has(line)) out.push('+ ' + line);
  return out.slice(0, max);
}

/**
 * The cases file, or an Error naming why it is unreadable. Node 22's
 * JSON.parse message quotes the bytes it failed on, ESC included, so the
 * reason is a fixed one (#1965); an uncaught throw used to print it raw. The
 * path is the operator's argument, shown with `visible` so a control
 * character in it reads as its code point.
 */
function readCases(casesPath) {
  try {
    return JSON.parse(readFileSync(casesPath, 'utf-8'));
  } catch (exc) {
    const why =
      exc instanceof SyntaxError
        ? jsonErrorReason(exc)
        : systemErrorReason(exc);
    return new Error(`cannot read ${visible(casesPath)}: ${why}`);
  }
}

/**
 * Run one case on both sides and say what to print. A label and an accept
 * reason are the cases file's text and go through `plain`; a diff line is the
 * subprocess's output, shown with `visible` so an escape or hidden character
 * reads as its code point instead of acting, and the line itself is kept
 * (#1965). A diff line never holds a newline: unifiedDiff splits on them.
 */
function compareCase(cfg, c, { masks, fired, accept }) {
  const cwd = c.isolate ? mkdtempSync(join(tmpdir(), 'shadow-')) : cfg.cwd;
  try {
    const base = run(cfg.baseline, c.argv, cwd, cfg.env);
    const cand = run(cfg.candidate, c.argv, cwd, cfg.env);
    const bOut = normalize(base.stdout, masks, fired);
    const cOut = normalize(cand.stdout, masks, fired);
    const label = plain(c.label, 4000);
    if (base.code === cand.code && bOut === cOut) {
      return { kind: 'ok', lines: [`ok     ${label}  (exit ${base.code})\n`] };
    }
    if (accept[c.label]) {
      const why = plain(accept[c.label], 4000);
      return { kind: 'accept', lines: [`accept ${label}  — ${why}\n`] };
    }
    const lines = [
      `DIVERGE ${label}  (exit base=${base.code} cand=${cand.code})\n`,
    ];
    if (base.code !== cand.code)
      lines.push(`        exit differs: base=${base.code} cand=${cand.code}\n`);
    for (const line of unifiedDiff(bOut, cOut))
      lines.push(`        ${visible(line, { quote: false })}\n`);
    return { kind: 'diverge', lines };
  } finally {
    if (c.isolate) rmSync(cwd, { recursive: true, force: true });
  }
}

export function main(argv = []) {
  const { opts, help, error } = parseArgs(argv);

  if (help) {
    console.log(USAGE);
    return 0;
  }
  if (error) {
    console.error(formatUsageError(CLI_SPEC.prog, error));
    return EXIT_USAGE;
  }

  const cfg = loadCases(opts.cases);
  return typeof cfg === 'number' ? cfg : runCases(cfg, opts.verbose);
}

/**
 * The cases file, or the exit code of one that cannot produce a verdict. A
 * file that is missing or does not parse is a usage error: exit 1 means a
 * divergence was found, and a typo in the config is not one (#1971).
 */
function loadCases(casesPath) {
  const cfg = readCases(casesPath);
  if (cfg instanceof Error) {
    console.error(formatUsageError(CLI_SPEC.prog, cfg.message));
    return EXIT_USAGE;
  }
  return refuseCases(cfg, casesPath) ?? cfg;
}

/** Compare every case, print the report, and return the exit code. */
function runCases(cfg, verbose) {
  const masks = buildMasks(cfg.normalize);
  // Null-prototype: `accept` comes straight from JSON, so on a plain object a
  // case labelled `toString` resolved to Object.prototype.toString and was
  // reported `accept` instead of DIVERGE -- a parity tool silently suppressing
  // a parity failure, which is the worst place in the family for this bug to
  // have landed (#479).
  const accept = Object.assign(Object.create(null), cfg.accept ?? {});
  const fired = new Set();
  const tally = { ok: 0, accept: 0, diverge: 0 };
  for (const c of cfg.cases) {
    const { kind, lines } = compareCase(cfg, c, { masks, fired, accept });
    tally[kind]++;
    if (kind !== 'ok' || verbose) process.stdout.write(logText(lines.join('')));
  }
  const { ok, accept: accepted, diverge: diverged } = tally;
  process.stdout.write(
    logText(
      `\n=== ${ok} ok, ${accepted} accepted, ${diverged} DIVERGE ` +
        `(${cfg.cases.length} cases) — masks fired: ${[...fired].join(', ') || 'none'} ===\n`,
    ),
  );
  return diverged > 0 ? 1 : 0;
}

// Direct execution (the skill runner execs this file via its shebang).
//
// `process.exitCode`, not `process.exit()`: a large `--json` payload exceeds
// the pipe buffer, and `process.exit` tears the process down mid-write, leaving
// truncated JSON that still exits 0 (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
