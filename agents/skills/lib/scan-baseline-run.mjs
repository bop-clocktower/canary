// The run contract of the shared scanner baseline (#1322): the flags, the
// exit codes and the reports every baseline-capable CLI shares. The file
// format, identity and comparison live in scan-baseline.mjs; see its header
// for why the baseline exists and how a finding is keyed.
//
// ## Exit codes
//
//   0  no finding outside the baseline (fixed findings never fail)
//   1  a finding outside the baseline; or --update-baseline refused growth
//   2  usage error, or a baseline file that is missing, unreadable or malformed
//   3  the scan checked zero items -- an abstention, never a pass (#508)
//
// ## Key base (#1801)
//
// A finding's `file` key is relative to the repository root of the baseline
// file, or to the baseline file's own directory outside a repository -- never
// to the caller's cwd, or a baseline written from the repo root would read as
// all-NEW plus all-FIXED from a workspace script run inside a package. A
// baseline written from the root keeps exactly the keys it had. Only the key
// moves: a NEW line prints the path as the scanner reported it.
//
// The root is the nearest ancestor holding a `.git` entry, found with fs
// alone: no git subprocess, so no `git` binary from PATH or from the scanned
// tree runs and no repository config is read (CWE-427, #1729). A finding path
// is never symlink-resolved, so a path from outside the root cannot be
// remapped onto an in-root key; only the root's own spelling is (macOS `/var`
// vs `/private/var`). A path outside the root keys as `../...` (or absolute),
// which no in-root key can equal.
//
// Standard library only, every Node global imported (lib-portability.test.ts).

import fs from 'node:fs';
import path from 'node:path';

import { visible } from './hardening/visible.mjs';
import {
  buildBaseline,
  compareBaseline,
  identityOf,
  parseBaseline,
  serializeBaseline,
} from './scan-baseline.mjs';

const EXIT_OK = 0;
const EXIT_NEW = 1;
const EXIT_USAGE = 2;
const EXIT_ABSTAINED = 3;

/** The longest list the text report prints before pointing at --json. */
const TEXT_LIST_LIMIT = 20;

const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

/** Help text every baseline-capable CLI appends, so the table cannot drift. */
export const BASELINE_HELP =
  'baseline:\n' +
  '  --baseline FILE         fail only on findings FILE does not hold\n' +
  '  --update-baseline FILE  write FILE from this scan (refuses growth)\n' +
  '  --allow-growth          let --update-baseline add new findings\n' +
  '\n' +
  'exit codes (with --baseline or --update-baseline):\n' +
  '  0  no finding outside the baseline (fixed ones never fail)\n' +
  '  1  a finding outside the baseline, or growth refused\n' +
  '  2  usage error, or a missing or malformed baseline file\n' +
  '  3  the scan checked zero items: abstained, never a pass';

/**
 * The flags a baseline-capable skill CLI spreads into its parse-args spec, so
 * every skill spells them the same way.
 */
export const BASELINE_FLAGS = {
  booleans: { '--allow-growth': 'allowGrowth' },
  values: {
    '--baseline': { key: 'baseline' },
    '--update-baseline': { key: 'updateBaseline' },
  },
};

/** A usage error for an impossible flag combination, else null. */
export function baselineFlagError(opts) {
  if (opts.baseline && opts.updateBaseline) {
    return 'argument --baseline: not allowed with --update-baseline';
  }
  if (opts.allowGrowth && !opts.updateBaseline) {
    return 'argument --allow-growth: only valid with --update-baseline';
  }
  return null;
}

/** Whether any baseline flag was given, i.e. the baseline contract applies. */
function baselineRequested(opts) {
  return Boolean(opts.baseline || opts.updateBaseline);
}

function loadBaseline(file, tool, optional) {
  if (!fs.existsSync(file)) {
    return optional ? {} : { error: `baseline file not found: ${file}` };
  }
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { error: `baseline file ${file} is unreadable (${e.message})` };
  }
  const parsed = parseBaseline(text, tool);
  if (parsed.error) return { error: `baseline file ${file} ${parsed.error}` };
  return parsed;
}

/** Resolve symlinks (macOS `/var` vs `/private/var`) when the path exists. */
function real(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * The directory every `file` key in `file` is relative to (#1801): the
 * nearest ancestor with a `.git` directory (a repository) or `.git` file (a
 * worktree or submodule), else the baseline file's own directory.
 */
function keyRoot(file) {
  const dir = path.dirname(path.resolve(file));
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return dir;
  }
}

/** Whether `abs` lies strictly inside `root`. */
function isInside(root, abs) {
  const rel = path.relative(root, abs);
  const escapes = rel === '..' || rel.startsWith(`..${path.sep}`);
  return rel !== '' && !escapes && !path.isAbsolute(rel);
}

/** Key each raw finding against `root`; remember how each file was reported. */
function keyFindings(findings, root) {
  const realRoot = real(root);
  const shown = new Map();
  const identities = findings.map((f) => {
    const abs = path.resolve(String(f.file));
    const base =
      !isInside(root, abs) && isInside(realRoot, abs) ? realRoot : root;
    const id = identityOf({ ...f, file: abs }, base);
    shown.set(id.file, String(f.file));
    return id;
  });
  return { identities, shown };
}

function verdictFor(mode, existing, cmp, checked, allowGrowth) {
  if (checked === 0) return { verdict: 'abstained', exitCode: EXIT_ABSTAINED };
  if (mode === 'compare') {
    return cmp.newCount
      ? { verdict: 'new', exitCode: EXIT_NEW }
      : { verdict: 'clean', exitCode: EXIT_OK };
  }
  if (existing && cmp.newCount && !allowGrowth) {
    return { verdict: 'growth-refused', exitCode: EXIT_NEW };
  }
  return { verdict: 'written', exitCode: EXIT_OK };
}

/**
 * Run the baseline contract for one scan.
 *
 * `opts` carries the parsed flags `{baseline, updateBaseline, allowGrowth}`,
 * `checked` the scan's denominator, `findings` one raw `{file, rule, anchor}`
 * per finding, keyed here with {@link identityOf} against {@link keyRoot}.
 * Reads and, in update mode, writes the baseline file. The result's
 * `exitCode` is the command's exit code.
 */
function runBaseline({ tool, opts, checked, findings }) {
  const mode = opts.updateBaseline ? 'update' : 'compare';
  const file = opts.updateBaseline || opts.baseline;
  const loaded = loadBaseline(file, tool, mode === 'update');
  if (loaded.error) {
    return { mode, file, exitCode: EXIT_USAGE, error: loaded.error };
  }
  const { identities, shown } = keyFindings(findings, keyRoot(file));
  const existing = loaded.baseline;
  const cmp = compareBaseline(existing ?? buildBaseline(tool, []), identities);
  const v = verdictFor(mode, existing, cmp, checked, opts.allowGrowth);
  if (v.verdict === 'written') {
    fs.writeFileSync(file, serializeBaseline(buildBaseline(tool, identities)));
  }
  return { mode, file, ...v, checked, cmp, initial: !existing, shown };
}

/** The JSON block a CLI adds to its payload as `baseline`. */
export function baselineJson(r) {
  if (r.error) return { file: r.file, mode: r.mode, error: r.error };
  return {
    file: r.file,
    mode: r.mode,
    verdict: r.verdict,
    checked: r.checked,
    new: r.cmp.newCount,
    fixed: r.cmp.fixedCount,
    baselined: r.cmp.baselined,
    entries: { new: r.cmp.new, fixed: r.cmp.fixed },
  };
}

/**
 * A listed field on one line (#2034): a newline shows as `\x0a`. A stored
 * baseline's file, rule or anchor may hold one, which split its FIXED line
 * and let the rest pass for a line of the skill's own; the per-line
 * `visible` in {@link withBaselineText} only saw each half. Output only.
 * The CLIs use it for a scanned file path and the baseline error too (#2042).
 */
export const oneLine = (v) => visible(v, { quote: false });

/** Report lines; `shown` maps a key back to the path the scanner reported. */
function listLines(label, entries, shown = new Map()) {
  const lines = entries.slice(0, TEXT_LIST_LIMIT).map((e) => {
    const fields = [shown.get(e.file) ?? e.file, e.rule, e.anchor];
    return `  ${label}  ${fields.map(oneLine).join('  ')} (x${e.count})`;
  });
  const more = entries.length - TEXT_LIST_LIMIT;
  if (more > 0) lines.push(`  ... and ${more} more (--json lists all)`);
  return lines;
}

const VERDICT_LINE = {
  abstained: () => `${ABSTAINED_LINE} The baseline was not compared.`,
  new: (r) =>
    `${r.cmp.newCount} finding(s) not in the baseline. Fix them, or accept ` +
    `them with --update-baseline ${r.file} --allow-growth.`,
  clean: (r) =>
    r.cmp.fixedCount
      ? `No new findings. ${r.cmp.fixedCount} fixed: run --update-baseline ` +
        `${r.file} to shrink the baseline.`
      : 'No new findings.',
  'growth-refused': (r) =>
    `Refused: ${r.cmp.newCount} new finding(s) would grow ${r.file}. ` +
    'Pass --allow-growth to accept them.',
  written: (r) => `Baseline written to ${r.file}.`,
};

/** The human-readable baseline report a CLI prints after its own output. */
function renderBaselineText(run) {
  if (run.error) return `baseline: ${oneLine(run.error)}`;
  const r = { ...run, file: oneLine(run.file) };
  const { checked, cmp } = r;
  const head =
    `Baseline ${r.file}: ${checked} checked, ${cmp.baselined} baselined, ` +
    `${cmp.newCount} new, ${cmp.fixedCount} fixed.`;
  const showNew = !(r.verdict === 'written' && r.initial);
  const lines = [
    head,
    ...(showNew ? listLines('NEW  ', cmp.new, r.shown) : []),
    ...listLines('FIXED', cmp.fixed),
    VERDICT_LINE[r.verdict](r),
  ];
  return lines.join('\n');
}

/**
 * The ratchet run for a skill scan result (`{findings, filesScanned}`, each
 * finding `{file, ruleId, snippet}`), or null when no baseline flag was given.
 * The snippet is the anchor: the scanners' line text is what survives an
 * insertion above it.
 */
export function skillBaseline(tool, opts, result) {
  if (!baselineRequested(opts)) return null;
  return runBaseline({
    tool,
    opts,
    checked: result.filesScanned,
    findings: result.findings.map((f) => ({
      file: f.file,
      rule: f.ruleId,
      anchor: f.snippet,
    })),
  });
}

/**
 * `text` with the baseline report appended, when there is one, made inert for
 * a terminal or CI log (#1959, CWE-150). Every skill text report passes
 * through here, and it echoes source lines and file paths a pull request
 * controls, so each line is `visible()`: an ESC, bidi or zero-width character
 * is shown as `\x1b` / `\u{202e}`, not dropped, so the reader still sees the
 * bytes the scanner flagged. Only the rendering changes; findings, `--json`
 * and baseline identity keep the snippet as scanned.
 */
export function withBaselineText(text, r) {
  const full = r ? `${text}\n\n${renderBaselineText(r)}` : text;
  return full
    .split('\n')
    .map((line) => visible(line, { quote: false }))
    .join('\n');
}
