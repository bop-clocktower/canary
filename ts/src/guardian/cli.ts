/**
 * CLI subcommands for `canary guardian`.
 *
 * The first commander CLI in the repo; the other sub-apps follow its pattern:
 *
 *   - A **factory** {@link createGuardianCommand} builds a fresh `commander`
 *     `Command` wired to an injectable {@link GuardianDeps} (stdout/stderr sinks,
 *     stdin, env, git/gh runners, network client factories). Unset deps fall
 *     back to the process-backed {@link defaultDeps}; tests build a
 *     command with capturing sinks and fake clients -- no global monkeypatching,
 *     no network. This is exactly how Python's `_build_client` /
 *     `_branch_protection_client` seams were replaced.
 *   - Commands are THIN: parse -> call the already-ported guardian library ->
 *     emit. No business logic lives in a handler.
 *   - Business exit codes are carried by throwing {@link CliExitError}
 *     (Python's `typer.Exit(n)`); a test's `parseAsync` catches it to read it.
 *     `.exitOverride()` turns commander's own usage errors into throws too, so a
 *     test never terminates the process.
 *
 * Command surface (kebab-case names; the first seven match the shipping Typer
 * CLI, the last is a TS-native addition, derived per ADR 0025):
 *   analyze | validate-coverage | harden-gate | pr-check | author-plan |
 *   mark-authored | watch | precision.
 *
 * Python->TS nuances honored:
 *   - `json.dumps(obj, indent=2)` -> `ensureAscii(JSON.stringify(obj, null, 2))`
 *     (indent-2 matches Python's `(', ', ': ')` separators byte-for-byte;
 *     `ensureAscii` restores the `ensure_ascii=True` default).
 *   - `rich.print("[green]x[/green]")` -> `pc.green('x')`. picocolors strips
 *     color when stdout is not a TTY (tests), so the plain text is byte-exact --
 *     the same way rich strips markup for a non-terminal sink. INTENTIONAL
 *     DEVIATION: rich also soft-wraps prose at 80 cols on a non-TTY sink; this
 *     port does NOT wrap. Content is identical; only newline placement differs
 *     for long human-readable lines. Notably this makes `analyze --json` emit
 *     VALID JSON here, whereas rich can wrap a long value mid-array and produce
 *     invalid JSON in Python -- we deliberately do not replicate that bug.
 *   - `typer.echo(x)` -> `deps.out(x)` (stdout); `typer.echo(x, err=True)` ->
 *     `deps.err(x)` (stderr).
 *   - non-ASCII output data (em-dash, arrows, check/cross glyphs) is written as
 *     `\u{...}` escapes to honor the ASCII-source rule, then emitted verbatim.
 *   - `subprocess.run(...)` -> `spawnSync(..., { maxBuffer: Infinity })` behind
 *     `deps.runGit`/`deps.runGh`, returning `null` on a missing binary (the
 *     Python `OSError`/`FileNotFoundError` fail-safe path).
 */

import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

import {
  Command,
  CommanderError,
  InvalidArgumentError,
  Option,
} from 'commander';
import { load as loadYaml } from 'js-yaml';
import pc from 'picocolors';

import {
  AgentTier,
  AuthoringContext,
  GeneratedTest,
  InSessionAgentProbe,
  InSessionAgentTier,
  decideBlock,
} from './agent-tier.js';
import { deriveReport, renderReport } from './adjudication.js';
import { configWarning } from './safe-text.js';
import {
  AdjudicationSource,
  GitHubAdjudicationSource,
  collectEvidence,
} from './adjudication-github.js';
import { emitAnalysis } from './analysis-emit.js';
import {
  EXIT_ABSTAINED,
  gateOutcome,
  GateOutcome,
  SkipEntry,
} from '../core/gate-result.js';
import {
  ChangedUnit,
  coverageDegradedNotice,
  coverageDeltaNotice,
  isSourcePath,
  resolveCoverage,
  resolveCoverageDelta,
  resolveCoverageWithInput,
  validateCoverageJson,
} from './coverage.js';
import { buildApiDelta, writeApiDelta } from './delta-emitter.js';
import { extractApiDiff } from './diff-extractor.js';
import {
  BranchProtection,
  HardGateAbstained,
  HardGateBlocked,
  RestBranchProtectionClient,
  applyHardGate,
  renderPlaybook,
} from './hard-gate.js';
import { CoverageRow, mapImpact } from './impact-mapper.js';
import { block, text } from '../core/hardening/human.js';
import { jsonErrorReason, systemErrorReason } from '../core/hardening/index.js';
import { ensureAscii } from '../util/ensure-ascii.js';
import { defaultAnalysesDir } from '../util/project-paths.js';
import { readStdinToEof } from '../util/read-stdin.js';
import { CliExitError } from '../util/exit-error.js';
import {
  GuardianFinding,
  GateMeta,
  DiffProvenance,
  DiffOrigin,
  MERGE_REF_WARNING,
  provenanceLine,
  GuardianConfig,
  applySuppressions,
  buildFindings,
  buildRegressionFindings,
  computeExitCode,
  effectiveGraphDepth,
  filterHeuristicNoise,
  filterSkipped,
  filterTestSupportUnits,
  filterTestUnits,
  filterTypeOnlyUnits,
  findReexportOnly,
  isCoverageAbstention,
  loadGuardianConfig,
  coverageExemptMatcher,
  escapeControls,
  renderFindings,
  scopeDiff,
  unverifiedCodeAnnouncement,
  unverifiedCodePaths,
  COMMENT_CHAR_BUDGET,
} from './pr-check.js';
import { isRecord } from './diff-coverage/types.js';
import {
  MutationReport,
  StrykerReport,
  runnerCompatibility,
  threadUnsafeTests,
} from './mutation.js';
import { MutationEngine, defaultMutationEngine } from './mutation-engine.js';
import { runMutation } from './mutation-run.js';
import { restoredNotice, withinCommentBudget } from './mutation-text.js';
import {
  abstainedReport,
  applyMutantSuppressions,
  mapStrykerReport,
  mutationExitCode,
  renderMutationReport,
} from './mutation-report.js';
import { buildWeakTestFindings } from './weak-test.js';
import {
  GitHubClient,
  GuardianIdentity,
  RestGitHubClient,
  STICKY_MARKER,
  degradationAnnotation,
  upsertStickyComment,
} from './pr-comment.js';
import { buildSummary } from './summary-emitter.js';
import { TierResolution, resolveTier } from './tier.js';

// --- Output data glyphs (load-bearing; emitted verbatim, ASCII-escaped source).
const EM_DASH = '\u{2014}';
const RIGHT_ARROW = '\u{2192}';
const CHECK = '\u{2713}';
const CROSS = '\u{2717}';

// Business exit signal; lives in a leaf module so lighter CLIs (gen-data) can
// throw it without importing this file's subprocess closure (#1377).
export { CliExitError } from '../util/exit-error.js';

/**
 * Normalize commander's usage-error exit code to typer/click's `2`. Commander
 * defaults usage errors (unknown/missing option, bad command, no-args help) to
 * exit 1; typer uses 2, so a script checking `$? -eq 2` for bad usage would
 * otherwise break. Explicit `--help`/`--version` exit 0 in BOTH, so leave those.
 * Used as the `.exitOverride()` callback on the program and every subcommand.
 */
function normalizeUsageExit(err: CommanderError): never {
  if (
    err.code !== 'commander.helpDisplayed' &&
    err.code !== 'commander.version'
  ) {
    err.exitCode = 2;
  }
  throw err;
}

/** Raised by `deps.sleep` to break the `watch` poll loop (Ctrl+C analog). */
export class WatchInterruptError extends Error {
  constructor() {
    super('watch interrupted');
    this.name = 'WatchInterruptError';
  }
}

/** Result of a shelled `git` call. `null` models a missing binary (OSError). */
export interface GitResult {
  code: number;
  stdout: string;
}

/** Result of a shelled `gh` call. */
export interface GhResult {
  status: number | null;
  stdout: string;
  stderr: string;
  failed: boolean; // binary missing / timed out (Python FileNotFoundError/Timeout)
}

/**
 * The subset of {@link GuardianDeps} that diff RESOLUTION alone needs (#593).
 *
 * Declared narrowly so a non-gate consumer (`canary briefing`) can reuse the
 * one `--diff`-omitted resolution path — the #369 trap lives in exactly one
 * place — without having to fake a comment client, an adjudication source or a
 * branch-protection client it will never call. `GuardianDeps` satisfies it
 * structurally, so every existing caller is unchanged.
 */
export interface DiffResolutionDeps {
  out(s: string): void;
  err(s: string): void;
  readStdin(): string;
  env: NodeJS.ProcessEnv;
  runGit(args: string[], cwd?: string): GitResult | null;
}

/**
 * Everything the CLI reaches the outside world through -- injected so tests run
 * with capturing sinks, a fixed env, and fake clients (no network, no real git).
 */
export interface GuardianDeps {
  out(s: string): void; // stdout line (a trailing newline is added)
  err(s: string): void; // stderr line
  readStdin(): string;
  env: NodeJS.ProcessEnv;
  cwd(): string;
  runGit(args: string[], cwd?: string): GitResult | null;
  runGh(args: string[]): GhResult;
  // `token` is read from `env` at the call site (#1445), never `process.env`.
  buildCommentClient(
    repo: string,
    prNumber: number,
    token: string,
  ): GitHubClient;
  buildAdjudicationSource(
    repo: string,
    token: string,
    identity: GuardianIdentity,
  ): AdjudicationSource;
  buildBranchProtectionClient(repo: string, token: string): BranchProtection;
  makeAgentTier(): AgentTier;
  sleep(secs: number): Promise<void>;
  /** Stryker's instrumenter and process (#486 slice 2); faked in tests. */
  mutationEngine: MutationEngine;
}

/**
 * Flags pinning `git diff` output to the shape the diff parser reads. Raw
 * `git diff` honours user config: `diff.mnemonicPrefix` (`i/`/`w/`),
 * `diff.noprefix` and `diff.srcPrefix`/`dstPrefix` leak into every scoped path
 * and suppression lookup; `color.diff=always` hides the `+++` headers behind
 * ANSI codes; `diff.external` replaces the patch with another tool's output.
 */
const PARSEABLE_DIFF_FLAGS = [
  '--no-ext-diff',
  '--no-color',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

/** `args` with {@link PARSEABLE_DIFF_FLAGS} inserted when it runs `git diff`. */
function withParseableDiff(args: string[]): string[] {
  return args[0] === 'diff'
    ? ['diff', ...PARSEABLE_DIFF_FLAGS, ...args.slice(1)]
    : args;
}

/** Run `git`; `null` when the binary is missing (Python OSError fail-safe). */
function spawnGit(args: string[], cwd?: string): GitResult | null {
  const res = spawnSync('git', withParseableDiff(args), {
    encoding: 'utf-8',
    maxBuffer: Infinity,
    ...(cwd ? { cwd } : {}),
  });
  if (res.error) return null;
  return { code: res.status ?? 1, stdout: res.stdout ?? '' };
}

/** Run `gh` with a 30s timeout; `failed` when it could not be spawned. */
function spawnGh(args: string[]): GhResult {
  const res = spawnSync('gh', args, {
    encoding: 'utf-8',
    timeout: 30_000,
    maxBuffer: Infinity,
  });
  if (res.error) return { status: null, stdout: '', stderr: '', failed: true };
  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    failed: false,
  };
}

/** Process-backed production defaults; `createGuardianCommand` merges over. */
export function defaultDeps(): GuardianDeps {
  return {
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    readStdin: () => {
      try {
        return readStdinToEof();
      } catch {
        return '';
      }
    },
    env: process.env,
    cwd: () => process.cwd(),
    runGit: spawnGit,
    runGh: spawnGh,
    buildCommentClient: (repo, prNumber, token) =>
      new RestGitHubClient(repo, prNumber, token),
    buildAdjudicationSource: (repo, token, identity) =>
      new GitHubAdjudicationSource(repo, token, {}, identity),
    buildBranchProtectionClient: (repo, token) =>
      new RestBranchProtectionClient(repo, token),
    makeAgentTier: () => new InSessionAgentTier(),
    sleep: (secs) => new Promise((resolve) => setTimeout(resolve, secs * 1000)),
    mutationEngine: defaultMutationEngine,
  };
}

/** ISO-8601 UTC timestamp with a `+00:00` offset (Python `isoformat`-shaped). */
function isoUtcNow(): string {
  return new Date().toISOString().replace('Z', '+00:00');
}

// --- shared environment/git helpers (Python module-level `_*` functions) ------

/**
 * Resolve `(repo, pr_number)` from GitHub Actions env, else `null`.
 *
 * `repo` comes from `GITHUB_REPOSITORY` (`owner/repo`). The PR number is parsed
 * from `GITHUB_REF` (`refs/pull/<n>/merge`); when that is not a PR ref, it falls
 * back to the `pull_request.number` field of the event JSON at
 * `GITHUB_EVENT_PATH`. Returns `null` if either piece cannot be resolved.
 */
export function prContextFromEnv(
  env: NodeJS.ProcessEnv,
): [string, number] | null {
  const repo = env['GITHUB_REPOSITORY'];
  if (!repo || !repo.includes('/')) return null;

  const ref = env['GITHUB_REF'] ?? '';
  const match = /^refs\/pull\/(\d+)\//.exec(ref);
  if (match) return [repo, Number.parseInt(match[1]!, 10)];

  const eventPath = env['GITHUB_EVENT_PATH'];
  if (eventPath) {
    try {
      const event = JSON.parse(readFileSync(eventPath, 'utf-8')) as unknown;
      const number =
        typeof event === 'object' && event !== null
          ? (event as { pull_request?: { number?: unknown } }).pull_request
              ?.number
          : undefined;
      if (typeof number === 'number' && Number.isInteger(number)) {
        return [repo, number];
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The `https://github.com/<owner>/<repo>/blob/<sha>` prefix for comment
 * permalinks, or `null` when it cannot be resolved.
 *
 * Prefers `pull_request.head.sha` from the event payload over `GITHUB_SHA`: on
 * a `pull_request` event `GITHUB_SHA` is the ephemeral merge commit, and a blob
 * URL against it can 404 once the ref is gone. The head SHA is a real commit on
 * the contributor's branch and stays resolvable.
 *
 * Returns `null` rather than a partial URL whenever repo or SHA is missing, so
 * {@link renderFindings} falls back to plain code text. That degradation is
 * deliberate: an unresolvable link still *looks* clickable, which is worse than
 * no link.
 */
export function blobBaseFromEnv(env: NodeJS.ProcessEnv): string | null {
  const repo = env['GITHUB_REPOSITORY'];
  if (!repo || !repo.includes('/')) return null;
  const sha = headShaFromEvent(env['GITHUB_EVENT_PATH']) ?? env['GITHUB_SHA'];
  if (!sha) return null;

  return `https://github.com/${repo}/blob/${sha}`;
}

/** The one field of a `pull_request` event payload the permalink base reads. */
interface PullRequestEventPayload {
  pull_request?: { head?: { sha?: unknown } };
}

/**
 * `pull_request.head.sha` from the event payload at `eventPath`, or `null`.
 *
 * Every failure — no path, unreadable file, non-JSON body, a payload without a
 * `pull_request` — returns `null` so {@link blobBaseFromEnv} falls through to
 * `GITHUB_SHA` rather than dropping links entirely: a merge-commit link still
 * beats no link.
 */
function headShaFromEvent(eventPath: string | undefined): string | null {
  if (!eventPath) return null;
  try {
    // Optional chaining carries the shape check: on a payload that is not an
    // object (a bare number or string), `?.` short-circuits to `undefined`
    // exactly as an explicit `typeof === 'object'` guard would.
    const event = JSON.parse(
      readFileSync(eventPath, 'utf-8'),
    ) as PullRequestEventPayload | null;
    const head = event?.pull_request?.head?.sha;
    if (typeof head !== 'string') return null;
    return head || null;
  } catch {
    return null;
  }
}

/**
 * At-desk fork signal (guard b), FAIL-CLOSED on ambiguity.
 *
 * Only two safe sentinels mean "not a fork": `CANARY_GUARDIAN_IS_FORK` UNSET, or
 * exactly `"0"` (after trim). ANY other non-empty value is treated as a fork, so
 * authoring is SKIPPED rather than fail-open writing to an untrusted checkout.
 */
export function isForkContext(env: NodeJS.ProcessEnv): boolean {
  const raw = env['CANARY_GUARDIAN_IS_FORK'];
  if (raw === undefined) return false;
  return raw.trim() !== '0';
}

/**
 * Who guardian's sticky comment is authored by (#1352), read at the CLI edge
 * so the core stays pure. `CANARY_GUARDIAN_LOGIN` replaces the
 * `github-actions[bot]` default (a PAT, or an App's `<slug>[bot]`);
 * `CANARY_GUARDIAN_APP_SLUG` adds the App-bot match. Blank means unset.
 * Exported as the one definition briefing also reads (#1678), so the two
 * comments always agree on what the variables mean.
 */
export function identityFromEnv(env: NodeJS.ProcessEnv): GuardianIdentity {
  // Blank is unset: '' must never become a login that matches a ghost author.
  const login = env['CANARY_GUARDIAN_LOGIN']?.trim();
  const appSlug = env['CANARY_GUARDIAN_APP_SLUG']?.trim();
  return { ...(login ? { login } : {}), ...(appSlug ? { appSlug } : {}) };
}

/**
 * Append `notice` to `$GITHUB_STEP_SUMMARY` (no-op unset) as one quoted line:
 * a CR/LF in it cannot leave the blockquote (#1756).
 */
function appendStepSummary(env: NodeJS.ProcessEnv, notice: string): void {
  appendStepSummaryBlock(env, `> ${escapeControls(notice)}`);
}

/** Append a markdown block verbatim to `$GITHUB_STEP_SUMMARY` (no-op unset). */
function appendStepSummaryBlock(env: NodeJS.ProcessEnv, block: string): void {
  const summaryPath = env['GITHUB_STEP_SUMMARY'];
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, `\n${block}\n`, 'utf-8');
  } catch {
    // best-effort
  }
}

/**
 * Resolve the analyses record `<ref>`: PR number (`pr-<n>`) from CI env, else the
 * short HEAD sha, else `"local"`. Fails safe to `"local"` when `git` is absent.
 */
export function resolveAnalysisRef(deps: GuardianDeps): string {
  const ctx = prContextFromEnv(deps.env);
  if (ctx !== null) return `pr-${ctx[1]}`;
  const res = deps.runGit(['rev-parse', '--short', 'HEAD']);
  if (res === null) return 'local'; // missing binary -> fail-safe
  return res.stdout.trim() || 'local';
}

/** Resolve the repository root via `git rev-parse --show-toplevel`. */
function gitToplevel(deps: GuardianDeps): string {
  const res = deps.runGit(['rev-parse', '--show-toplevel']);
  if (res !== null && res.code === 0 && res.stdout.trim()) {
    return res.stdout.trim();
  }
  return deps.cwd();
}

/** Resolve the real git dir for `root` via `git rev-parse --git-dir`. */
function gitDir(deps: GuardianDeps, root: string): string {
  const res = deps.runGit(['rev-parse', '--git-dir'], root);
  if (res !== null && res.code === 0 && res.stdout.trim()) {
    const resolved = res.stdout.trim();
    return isAbsolute(resolved) ? resolved : join(root, resolved);
  }
  return join(root, '.git');
}

const AUTHORED_SENTINEL_NAME = 'canary-guardian-authored';

/** Absolute path to the guardian's authored-tests sentinel under `root`. */
function authoredSentinelPath(deps: GuardianDeps, root: string): string {
  return join(gitDir(deps, root), AUTHORED_SENTINEL_NAME);
}

// The sentinel's FIRST line stamps the HEAD the guardian authored at:
// `HEAD <sha>`. Every line after it is one authored path. Anchored at the start
// of the body and hex-only, with a trailing `[ \t\r]*` so a CRLF-written file
// still parses -- anything else reads as malformed, which fails OPEN.
const SENTINEL_HEAD_RE = /^HEAD ([0-9a-fA-F]{7,64})[ \t\r]*(?:\n|$)/;

/**
 * Parse the `HEAD <sha>` stamp off a sentinel body; `null` when malformed.
 *
 * Malformed covers empty, headerless (the pre-#456 paths-only format), and any
 * unparseable first line. Callers MUST treat `null` as "cannot verify" and fail
 * OPEN -- an unreadable sentinel must never wedge authoring off (#456).
 */
function sentinelHeadStamp(text: string): string | null {
  const match = SENTINEL_HEAD_RE.exec(text);
  return match === null ? null : match[1]!.toLowerCase();
}

/** Current `HEAD` sha for `root`, or `null` when git/HEAD is unavailable. */
function headSha(deps: GuardianDeps, root: string): string | null {
  const res = deps.runGit(['rev-parse', 'HEAD'], root);
  if (res === null || res.code !== 0) return null; // no git / no commits
  return res.stdout.trim().toLowerCase() || null;
}

/**
 * Is the loop guard live, i.e. is the sentinel stamped at the CURRENT `HEAD`
 * (#456)? Stamping HEAD makes the guard self-expiring once the staged tests are
 * committed. Every unverifiable state FAILS OPEN (returns `false`).
 */
function authoredSentinelActive(deps: GuardianDeps, root: string): boolean {
  let body: string;
  try {
    body = readFileSync(authoredSentinelPath(deps, root), 'utf-8');
  } catch {
    return false; // absent or unreadable -> fail open
  }
  const stamp = sentinelHeadStamp(body);
  if (stamp === null) return false; // malformed -> fail open
  const head = headSha(deps, root);
  if (head === null) return false; // unverifiable -> fail open
  return head === stamp;
}

/**
 * Return raw unified-diff text from a source.
 *
 * `source === '-'` reads stdin; a path reads that file; `null` runs `git diff`
 * and falls back to `git diff --staged` when the worktree is clean.
 *
 * This is the AT-DESK resolution: the working tree is the subject. `pr-check`
 * uses {@link readPrDiff} instead, which prefers the PR diff in CI (#369).
 */
function readDiff(source: string | null, deps: GuardianDeps): string {
  if (source === '-') return deps.readStdin();
  if (source !== null) return readFileSync(source, 'utf-8');
  return readWorktreeDiff(deps);
}

/** `git diff`, falling back to `git diff --staged` on a clean worktree. */
function readWorktreeDiff(deps: DiffResolutionDeps): string {
  const unstaged = deps.runGit(['diff'])?.stdout ?? '';
  if (unstaged.trim()) return unstaged;
  return deps.runGit(['diff', '--staged'])?.stdout ?? '';
}

/**
 * Where an omitted-`--diff` resolution ended up (#369). Re-exported from
 * `pr-check.js`, which owns it so `DiffProvenance.origin` can be typed without
 * a cycle; the alias keeps this module's public surface unchanged.
 */
export type { DiffOrigin } from './pr-check.js';

/** A resolved diff plus the provenance the caller needs to warn accurately. */
export interface ResolvedDiff {
  text: string;
  origin: DiffOrigin;
  /** The git rev the diff was taken against; only set for `ci-base`. */
  base: string | null;
  /**
   * The PR head sha the diff was taken to, when it was not `HEAD` (#883): a
   * `pull_request` checkout sits on the MERGE REF, so the PR's own diff has to
   * be taken to the event-declared head instead.
   */
  head?: string | null;
}

/**
 * The PR head sha the CI event declares, if this is a `pull_request` event.
 *
 * Distinct from {@link eventBaseSha}: that answers "what are we diffing
 * against", this answers "what SHOULD the diffed HEAD be". They are compared in
 * {@link detectMergeRef} (#761).
 */
function eventHeadSha(env: NodeJS.ProcessEnv): string | null {
  const eventPath = env['GITHUB_EVENT_PATH'];
  if (!eventPath) return null;
  let sha: unknown;
  try {
    const event = JSON.parse(readFileSync(eventPath, 'utf-8')) as {
      pull_request?: { head?: { sha?: string } };
    } | null;
    sha = event?.pull_request?.head?.sha;
  } catch {
    return null;
  }
  return typeof sha === 'string' && sha.trim() ? sha.trim() : null;
}

/** Resolve `HEAD` to a full sha, or null when git cannot answer. */
export function resolveHeadSha(deps: DiffResolutionDeps): string | null {
  const res = deps.runGit(['rev-parse', 'HEAD']);
  if (res === null || res.code !== 0) return null;
  const sha = res.stdout.trim();
  return sha || null;
}

/**
 * True when HEAD is a `pull_request` MERGE REF, not the PR head (#761): a diff
 * to `refs/pull/<n>/merge` sweeps in every commit merged into base since the
 * base sha (a one-file PR read as 43 files). A comparison against the event's
 * PR head sha, false whenever either side is unknown.
 */
export function detectMergeRef(
  headSha: string | null,
  deps: DiffResolutionDeps,
): boolean {
  if (deps.env['GITHUB_EVENT_NAME'] !== 'pull_request') return false;
  const declared = eventHeadSha(deps.env);
  if (!declared || !headSha) return false;
  return declared !== headSha;
}

/**
 * The event-declared PR head, when it resolves to a local commit (#883).
 *
 * Diffing to it instead of `HEAD` judges the PR's own changes rather than the
 * merge ref's widened set. Null outside a `pull_request` event or when the sha
 * was not fetched (a shallow checkout) — the caller then diffs to `HEAD` and
 * {@link detectMergeRef} still discloses the widening.
 */
function resolvePrHead(deps: DiffResolutionDeps): string | null {
  if (deps.env['GITHUB_EVENT_NAME'] !== 'pull_request') return null;
  const sha = eventHeadSha(deps.env);
  if (!sha) return null;
  const res = deps.runGit([
    'rev-parse',
    '--verify',
    '--quiet',
    `${sha}^{commit}`,
  ]);
  return res !== null && res.code === 0 ? sha : null;
}

/** True when the process looks like a CI runner rather than a dev worktree. */
function isCiContext(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env['GITHUB_ACTIONS'] || env['CI']);
}

/** Shape of the slice of the Actions event payload we read. */
interface PullRequestEvent {
  pull_request?: { base?: { sha?: unknown } };
}

/**
 * Read `pull_request.base.sha` from the Actions event payload, if present.
 *
 * Optional chaining over a narrow interface (rather than an `unknown` +
 * `typeof` ladder) keeps this at one branch per real failure mode: unreadable
 * file, unparseable JSON, or a payload without a usable sha.
 */
function eventBaseSha(env: NodeJS.ProcessEnv): string | null {
  const eventPath = env['GITHUB_EVENT_PATH'];
  if (!eventPath) return null;
  let sha: unknown;
  try {
    const event = JSON.parse(
      readFileSync(eventPath, 'utf-8'),
    ) as PullRequestEvent | null;
    sha = event?.pull_request?.base?.sha;
  } catch {
    return null;
  }
  return typeof sha === 'string' && sha.trim() ? sha.trim() : null;
}

/**
 * Base-rev candidates for the PR diff, most-preferred first.
 *
 * `origin/<ref>` leads because `actions/checkout` fetches the base branch under
 * the remote namespace and usually does NOT create a local branch for it; the
 * bare `<ref>` covers checkouts that do. The event payload's `base.sha` is the
 * last resort — exact, but only present on `pull_request` events.
 */
function baseRefCandidates(env: NodeJS.ProcessEnv): string[] {
  const candidates: string[] = [];
  const baseRef = env['GITHUB_BASE_REF']?.trim();
  if (baseRef) candidates.push(`origin/${baseRef}`, baseRef);
  const sha = eventBaseSha(env);
  if (sha) candidates.push(sha);
  return candidates;
}

/**
 * Return the first base candidate that actually resolves to a commit locally.
 *
 * A shallow clone (`fetch-depth: 1`, the `actions/checkout` default) will NOT
 * have the base commit, so every candidate fails `rev-parse` and we return
 * `null` — the caller then falls back to the worktree diff and warns.
 */
function resolveBaseRev(deps: DiffResolutionDeps): string | null {
  for (const candidate of baseRefCandidates(deps.env)) {
    const res = deps.runGit([
      'rev-parse',
      '--verify',
      '--quiet',
      `${candidate}^{commit}`,
    ]);
    if (res !== null && res.code === 0 && res.stdout.trim()) return candidate;
  }
  return null;
}

/**
 * Resolve the diff `pr-check` should scope (#369). An explicit `--diff` wins;
 * in CI with a base rev it is `git diff <base>...HEAD` (merge base, so commits
 * landing on base mid-PR stay out); otherwise the working-tree diff.
 */
export function readPrDiff(
  source: string | null,
  deps: DiffResolutionDeps,
): ResolvedDiff {
  if (source === '-') {
    return { text: deps.readStdin(), origin: 'stdin', base: null };
  }
  if (source !== null) {
    return { text: readFileSync(source, 'utf-8'), origin: 'file', base: null };
  }
  if (isCiContext(deps.env)) {
    const base = resolveBaseRev(deps);
    if (base !== null) {
      const head = resolvePrHead(deps);
      const res = deps.runGit(['diff', `${base}...${head ?? 'HEAD'}`]);
      if (res !== null && res.code === 0) {
        return { text: res.stdout, origin: 'ci-base', base, head };
      }
    }
  }
  return { text: readWorktreeDiff(deps), origin: 'worktree', base: null };
}

// Built from the shared fragment so the annotation and the rendered provenance
// line cannot drift into describing the same defect two different ways (#761).
const MERGE_REF_NOTICE =
  `guardian: ${MERGE_REF_WARNING} — findings may name files this PR never ` +
  'touched. Check out with `ref: ${{ github.event.pull_request.head.sha }}`, ' +
  'or diff to that sha instead of HEAD.';

const EMPTY_CI_DIFF_NOTICE =
  'guardian: 0 changed paths — fell back to a working-tree `git diff`, which ' +
  'is empty on a clean CI checkout, so NOTHING was verified. Pass ' +
  '`--diff <base>...<head>`, or checkout with `fetch-depth: 0` so the PR base ' +
  'ref resolves automatically.';

/**
 * Warn LOUDLY when a CI run scoped zero paths off the worktree fallback (#369).
 *
 * Fires only for the exact broken shape — `--diff` omitted, CI detected, base
 * rev unresolvable, and zero changed paths. A diff that DID carry paths which
 * were then all skipped is a legitimate no-op and stays quiet.
 *
 * Deliberately non-blocking: it annotates (`::warning::` + step summary +
 * stderr) rather than exiting non-zero, so adopting an engine upgrade never
 * flips a green build red — but a silent green no-op becomes impossible.
 */
export function warnIfEmptyCiDiff(
  resolved: ResolvedDiff,
  unitCount: number,
  deps: DiffResolutionDeps,
): void {
  if (resolved.origin !== 'worktree') return;
  if (unitCount > 0) return;
  if (!isCiContext(deps.env)) return;
  deps.out(degradationAnnotation(EMPTY_CI_DIFF_NOTICE));
  appendStepSummary(deps.env, EMPTY_CI_DIFF_NOTICE);
  deps.err(EMPTY_CI_DIFF_NOTICE);
}

// --- analyze ------------------------------------------------------------------

function loadSpec(path: string, deps: GuardianDeps): Record<string, unknown> {
  if (!existsSync(path)) {
    deps.err(`Spec file not found: ${text(path)}`);
    throw new CliExitError(2);
  }
  const source = readFileSync(path, 'utf-8');
  // Python `_load_spec`: `.json` -> json.loads; otherwise yaml.safe_load (with a
  // json.loads fallback only if PyYAML is absent, which it isn't in practice).
  // YAML is a JSON superset, so js-yaml `load` parses .yaml/.yml OpenAPI specs
  // Python accepted. A parse error propagates (Python lets it raise too).
  if (path.endsWith('.json')) {
    return JSON.parse(source) as Record<string, unknown>;
  }
  return (loadYaml(source) ?? {}) as Record<string, unknown>;
}

/**
 * A row `mapImpact` can key: an object with a string `path` and `method`. Every
 * other element is skipped, so one malformed row cannot crash `analyze`.
 */
function isKeyableCoverageRow(row: unknown): row is CoverageRow {
  const r = row as Partial<CoverageRow> | null;
  return typeof r?.path === 'string' && typeof r.method === 'string';
}

function loadCoverage(path: string): CoverageRow[] {
  if (!existsSync(path)) return [];
  try {
    const data = JSON.parse(readFileSync(path, 'utf-8')) as unknown;
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      const endpoints = (data as { endpoints?: unknown }).endpoints;
      return Array.isArray(endpoints)
        ? endpoints.filter(isKeyableCoverageRow)
        : [];
    }
    return [];
  } catch {
    return [];
  }
}

function tryPostPrComment(
  summary: string,
  prUrl: string | undefined,
  deps: GuardianDeps,
): void {
  if (!prUrl) return;
  const result = deps.runGh(['pr', 'comment', prUrl, '--body', summary]);
  if (result.failed) return; // missing binary / timeout -> Python `pass`
  if (result.status === 0) {
    deps.out(pc.green('Posted impact summary as PR comment.'));
  } else {
    deps.out(
      `${pc.yellow('Could not post PR comment:')} ${text(result.stderr.trim())}`,
    );
  }
}

interface AnalyzeOptions {
  pr?: string;
  specBefore?: string;
  specAfter?: string;
  suite: string;
  coverage?: string;
  dryRun?: boolean;
  json?: boolean;
  emitDiff?: string;
  dbUrl?: string;
}

function analyzeCmd(
  commit: string | undefined,
  opts: AnalyzeOptions,
  deps: GuardianDeps,
): void {
  let beforeSpec: Record<string, unknown> = {};
  let afterSpec: Record<string, unknown> = {};
  if (!opts.specBefore || !opts.specAfter) {
    deps.out(
      `${pc.yellow('Tip:')} pass --spec-before and --spec-after to diff two OpenAPI specs.`,
    );
    deps.out(
      'Without spec files, guardian reports no diff (use for testing the pipeline).',
    );
  } else {
    beforeSpec = loadSpec(opts.specBefore, deps);
    afterSpec = loadSpec(opts.specAfter, deps);
  }

  const diff = extractApiDiff(beforeSpec, afterSpec);
  const sha = commit ?? 'unknown';

  if (opts.emitDiff) {
    const generated = isoUtcNow();
    writeApiDelta(
      buildApiDelta(diff, sha, opts.suite, generated),
      opts.emitDiff,
    );
    deps.out(
      `${pc.green('Wrote api-delta.json')} ${RIGHT_ARROW} ${text(opts.emitDiff)}`,
    );
  }

  const coverageRows = opts.coverage ? loadCoverage(opts.coverage) : [];
  const gaps = mapImpact(diff, coverageRows);
  const summary = buildSummary(gaps, sha, opts.suite);

  // #508 advisory abstention (D3): a diff with zero endpoints analyzed
  // nothing. gateOutcome is the only decision point -- no local === 0.
  const endpointCount =
    diff.added.length + diff.removed.length + diff.changed.length;
  const outcome = gateOutcome(
    { checked: endpointCount, findings: gaps },
    'advisory',
    { noun: 'endpoint(s)' },
  );
  if (outcome.abstained) {
    deps.out(block(outcome.summaryLine));
    deps.out(
      'guardian: the spec diff contains zero endpoints, so there was no ' +
        'impact to analyze. Pass --spec-before/--spec-after pointing at ' +
        'specs that actually differ.',
    );
  }

  if (opts.json) {
    deps.out(
      ensureAscii(
        JSON.stringify(
          {
            commit: sha,
            suite: opts.suite,
            added: diff.added.length,
            removed: diff.removed.length,
            changed: diff.changed.length,
            checked: endpointCount,
            abstained: outcome.abstained,
            gaps: gaps.map((g) => ({
              path: g.path,
              method: g.method,
              change_type: g.change_type,
              severity: g.severity,
              affected_tests: g.affected_tests,
            })),
          },
          null,
          2,
        ),
      ),
    );
  } else {
    deps.out(summary);
  }

  if (!opts.dryRun && !opts.json) {
    tryPostPrComment(summary, opts.pr, deps);
  }
}

// --- validate-coverage --------------------------------------------------------

interface ValidateCoverageOptions {
  strict?: boolean;
  json?: boolean;
}

const MAX_COVERAGE_BYTES = 25 * 1024 * 1024;

/** The validator's denominator: entries in the `files` map (#508). */
function coverageEntryCount(data: unknown): number {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return 0;
  }
  const files = (data as Record<string, unknown>)['files'];
  if (typeof files !== 'object' || files === null || Array.isArray(files)) {
    return 0;
  }
  return Object.keys(files).length;
}

function validateCoverageCmd(
  path: string,
  opts: ValidateCoverageOptions,
  deps: GuardianDeps,
): void {
  let body: string;
  try {
    const st = statSync(path);
    if (st.isDirectory() || st.size > MAX_COVERAGE_BYTES) {
      deps.out(
        `${pc.red(pc.bold(`${CROSS} cannot read ${text(path)}:`))} not a readable file within the size limit`,
      );
      throw new CliExitError(2);
    }
    body = readFileSync(path, 'utf-8');
  } catch (exc) {
    if (exc instanceof CliExitError) throw exc;
    deps.out(
      `${pc.red(pc.bold(`${CROSS} cannot read ${text(path)}:`))} ${systemErrorReason(exc)}`,
    );
    throw new CliExitError(2);
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (exc) {
    // #2004: the parser's message quotes the file; name its position only.
    deps.out(
      `${pc.red(pc.bold(`${CROSS} ${text(path)}:`))} ${jsonErrorReason(exc)}`,
    );
    throw new CliExitError(2);
  }

  const problems = validateCoverageJson(data);
  const errors = problems.filter((p) => p.severity === 'error');
  const warnings = problems.filter((p) => p.severity === 'warning');
  const valid = errors.length === 0;
  const outcome = gateOutcome(
    { checked: coverageEntryCount(data), findings: problems },
    'advisory',
    { noun: 'file entrie(s)' },
  );

  if (opts.json) {
    // Plain stdout, NOT colored -- producer-controlled keys must not be
    // interpreted as markup, and the payload must stay valid JSON.
    deps.out(
      ensureAscii(
        JSON.stringify(
          {
            valid,
            problems: problems.map((pr) => ({
              severity: pr.severity,
              location: pr.location,
              message: pr.message,
            })),
            checked: coverageEntryCount(data),
            abstained: outcome.abstained,
          },
          null,
          2,
        ),
      ),
    );
  } else {
    for (const pr of errors) {
      deps.out(
        `${pc.red(pc.bold('error'))} ${text(pr.location)}: ${text(pr.message)}`,
      );
    }
    for (const pr of warnings) {
      deps.out(
        `${pc.yellow('warning')} ${text(pr.location)}: ${text(pr.message)}`,
      );
    }
    if (valid && warnings.length === 0) {
      if (outcome.abstained) {
        deps.out(block(outcome.summaryLine));
        deps.out(
          `guardian: ${text(path)} carries zero file entries ${EM_DASH} nothing ` +
            'was validated. Check that the producer wrote a non-empty ' +
            "'files' map.",
        );
      } else {
        deps.out(
          pc.green(
            pc.bold(
              `${CHECK} ${text(path)} is a valid coverage-json document.`,
            ),
          ),
        );
      }
    } else if (valid) {
      deps.out(
        `${pc.green(`${CHECK} valid`)} with ${warnings.length} warning(s) ${EM_DASH} coverage is usable but degraded.`,
      );
    } else {
      deps.out(
        `${pc.red(pc.bold(`${CROSS} invalid`))} ${EM_DASH} ${errors.length} error(s); this coverage would be dropped.`,
      );
    }
  }

  if (errors.length > 0 || (opts.strict && warnings.length > 0)) {
    throw new CliExitError(1);
  }
}

// --- harden-gate --------------------------------------------------------------

interface HardenGateOptions {
  apply?: boolean;
  repo?: string;
  branch: string;
  check: string;
  token?: string;
  force?: boolean;
}

async function hardenGateCmd(
  opts: HardenGateOptions,
  deps: GuardianDeps,
): Promise<void> {
  const repo = opts.repo;
  if (!repo) {
    deps.out(
      `${pc.red(pc.bold(`${CROSS} no repo`))} ${EM_DASH} pass --repo owner/repo or set GITHUB_REPOSITORY.`,
    );
    throw new CliExitError(2);
  }

  // #2000: renderPlaybook flattens repo, branch and check itself, so this
  // playbook and the one a HardGate exception carries are both inert.
  const playbook = renderPlaybook(repo, opts.branch, opts.check);

  // ADR 0025: precision is derived from merged PRs, not stored locally.
  deps.out(
    pc.yellow(
      `guardian precision: not measured here ${EM_DASH} run ` +
        '`canary guardian precision` (or the weekly Guardian precision workflow).',
    ),
  );

  if (!opts.apply) {
    deps.out(
      `${pc.bold('Dry run')} ${EM_DASH} would require the '${text(opts.check)}' check on ${text(repo)}@${text(opts.branch)}.`,
    );
    deps.out(
      'On --apply this merges into existing protection (or creates minimal ' +
        'protection if the branch is unprotected) and first verifies the ' +
        `context is real. Re-run with ${pc.bold('--apply')} (needs an admin ` +
        'token), or do it manually:\n',
    );
    deps.out(playbook);
    return;
  }

  if (!opts.token) {
    deps.out(
      `${pc.red(pc.bold(`${CROSS} --apply needs an admin token`))} (pass --token or set GITHUB_TOKEN).\n`,
    );
    deps.out(playbook);
    throw new CliExitError(2);
  }

  const client = deps.buildBranchProtectionClient(repo, opts.token);
  let plan;
  try {
    plan = await applyHardGate(
      client,
      repo,
      opts.branch,
      opts.check,
      opts.force ?? false,
    );
  } catch (exc) {
    if (exc instanceof HardGateAbstained) {
      const outcome = gateOutcome({ checked: 0, findings: [] }, 'gate', {
        noun: 'check context(s)',
      });
      deps.out(block(outcome.summaryLine));
      deps.out(`${pc.red(pc.bold(`${CROSS} ${text(exc.reason)}`))}\n`);
      deps.out(exc.playbook);
      throw new CliExitError(outcome.exitCode); // 3, never 1
    }
    if (exc instanceof HardGateBlocked) {
      deps.out(`${pc.red(pc.bold(`${CROSS} ${text(exc.reason)}`))}\n`);
      deps.out(exc.playbook);
      throw new CliExitError(1);
    }
    throw exc;
  }

  if (plan.already_required) {
    deps.out(
      pc.green(
        `${CHECK} '${text(opts.check)}' is already required on ${text(repo)}@${text(opts.branch)} ${EM_DASH} nothing to do.`,
      ),
    );
  } else {
    const verb = plan.creates_protection
      ? 'created protection and required'
      : 'required';
    deps.out(
      pc.green(
        pc.bold(
          `${CHECK} ${verb} '${text(opts.check)}' on ${text(repo)}@${text(opts.branch)}.`,
        ),
      ),
    );
  }
  deps.out(
    pc.dim(
      `Finish the flip: set the exit gate to hard too ${EM_DASH} ` +
        'guardian.pr.gate = "hard" in canary.config.json, or ' +
        'canary.guardian.pr.gate in harness.config.json ' +
        '(or run pr-check --gate hard).',
    ),
  );
}

// --- precision (ADR 0025) -----------------------------------------------------

interface PrecisionOptions {
  repo?: string;
  days: number;
  json?: boolean;
}

/**
 * Derive guardian precision from merged PRs on demand (ADR 0025): the sticky's
 * first vs last revision, the merged diff's suppressions, and nothing stored.
 * Exits 2 without a repo or token rather than reporting an empty sample.
 */
async function precisionCmd(
  opts: PrecisionOptions,
  deps: GuardianDeps,
): Promise<void> {
  const token = deps.env['GITHUB_TOKEN'];
  if (!opts.repo || !token) {
    deps.out(
      `${pc.red(pc.bold(`${CROSS} precision needs --repo and GITHUB_TOKEN`))} ` +
        `${EM_DASH} nothing was measured.`,
    );
    throw new CliExitError(2);
  }
  const since = new Date(Date.now() - opts.days * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const source = deps.buildAdjudicationSource(
    opts.repo,
    token,
    identityFromEnv(deps.env),
  );
  const { evidence, scanned } = await collectEvidence(source, since);
  const report = deriveReport(evidence, scanned);
  deps.out(
    opts.json
      ? ensureAscii(JSON.stringify({ since, ...report }, null, 2))
      : `${block(renderReport(report))}\nwindow: merged since ${text(since)}`,
  );
}

// --- pr-check -----------------------------------------------------------------

/**
 * Upsert the Phase-2 sticky PR comment (behavior-preserving extraction). When no
 * PR context is resolvable from env, prints the body instead of crashing; a
 * read-only-token degradation is surfaced LOUDLY.
 */
async function postStickyComment(
  findings: GuardianFinding[],
  resolution: TierResolution,
  deps: GuardianDeps,
  gateMeta: GateMeta | null = null,
): Promise<void> {
  const body = renderFindings(
    findings,
    'comment',
    resolution.effective,
    resolution.degraded_notice,
    gateMeta,
    blobBaseFromEnv(deps.env),
  );
  const ctx = prContextFromEnv(deps.env);
  if (ctx === null) {
    deps.out(`guardian: no PR context in env ${EM_DASH} printing instead.`);
    deps.out(body);
    return;
  }
  // An empty token degrades inside upsertStickyComment with a notice naming
  // GITHUB_TOKEN (#1445); the client never sends an empty bearer.
  const token = deps.env['GITHUB_TOKEN'] ?? '';
  const client = deps.buildCommentClient(ctx[0], ctx[1], token);
  const res = await upsertStickyComment(
    client,
    body,
    STICKY_MARKER,
    identityFromEnv(deps.env),
  );
  if (res.action === 'degraded' && res.notice && res.comment_id !== null) {
    // #1685: the comment landed, but under an author the next run won't adopt.
    deps.err(degradationAnnotation(res.notice));
    appendStepSummary(deps.env, res.notice);
  } else if (res.action === 'degraded' && res.notice) {
    deps.out(degradationAnnotation(res.notice));
    appendStepSummary(deps.env, res.notice);
    // #1467: the comment was the verdict's only reader-facing surface, so a
    // failed post must not lose it -- print it to the job log and the summary.
    deps.out(body);
    appendStepSummaryBlock(deps.env, body);
  }
}

/** An abstained run judged nothing, so no agent tier was ever in play. */
const NO_TIER: TierResolution = {
  requested: 0,
  effective: 0,
  degraded_notice: null,
};

/** The gate's no-op line, shared by the pre- and post-filter exits. */
// D7: every filtered path stays visible as a SkipEntry, never folded
// into "passed". One entry per path so the rendered count still equals
// the path count the old `N path(s) skipped` line reported.
function prCheckSkipEntries(
  skipped: ChangedUnit[],
  testUnits: ChangedUnit[],
  barrelUnits: ChangedUnit[],
  supportUnits: ChangedUnit[] = [],
  typeOnlyUnits: ChangedUnit[] = [],
  nonSourceUnits: ChangedUnit[] = [],
): SkipEntry[] {
  return [
    ...skipped.map((u) => ({ name: u.path, reason: 'skipGlobs' })),
    ...testUnits.map((u) => ({ name: u.path, reason: 'test path' })),
    // #565: distinct from 'test path' on purpose -- these are test
    // infrastructure recognised by filename idiom, and adjudication needs to
    // tell the two suppression causes apart.
    ...supportUnits.map((u) => ({ name: u.path, reason: 'test support' })),
    // #562: likewise distinct -- adjudication has to be able to measure this
    // class separately, since it is the one that held precision at 13/20.
    ...typeOnlyUnits.map((u) => ({ name: u.path, reason: 'type-only module' })),
    // #928: config/data files, below the source floor.
    ...nonSourceUnits.map((u) => ({ name: u.path, reason: 'non-source' })),
    ...barrelUnits.map((u) => ({
      name: u.path,
      reason: 're-export barrel',
    })),
  ];
}

/**
 * The heuristic-noise skip class (#413), which is only knowable AFTER the
 * coverage ladder has scored each unit — so it cannot join
 * {@link prCheckSkipEntries}, which must be built before the abstain exit.
 * Kept a named function so the reason token has exactly one definition.
 */
function heuristicSkipEntries(noisePaths: string[]): SkipEntry[] {
  return noisePaths.map((p) => ({ name: p, reason: 'heuristic-ineligible' }));
}

// Remediation is required copy (#508): say WHY the denominator
// collapsed and the first fix step. The #456 class, now loud.
const PR_CHECK_ABSTAIN_REMEDIATION = [
  'guardian: the diff contained no findings-eligible units, so NO ' +
    'coverage was verified. This is not a pass (exit 3, abstained).',
  'If you expected verification: in CI, checkout with fetch-depth: 0 ' +
    'or pass --diff <base>...HEAD; locally, confirm the diff is ' +
    'non-empty and skipGlobs/heuristicExclude are not filtering ' +
    'every path.',
];

/**
 * #1748: the abstention that changed code is said on its own line, as a
 * `::notice` and in the step summary, so it never reads as a docs-only PR. The
 * exit code is still 3: failing the required check on it is a merge-policy call
 * this producer does not make on the maintainer's behalf.
 */
function announceUnverifiedCode(
  paths: readonly string[],
  say: (line: string) => void,
  deps: GuardianDeps,
): void {
  const { line, notice, summary } = unverifiedCodeAnnouncement(paths);
  say(line);
  say(notice);
  appendStepSummary(deps.env, summary);
}

/**
 * Exit 3 with the structural abstention line + remediation (#508). Nothing was
 * eligible (docs, tests, config), so under `--post-comment` it also upserts the
 * ✅ "nothing to test" sticky and an earlier ⚠️ one cannot linger (#928).
 */
async function abstainPrCheck(
  skipped: SkipEntry[],
  opts: { format: string; postComment?: boolean },
  deps: GuardianDeps,
  provenance: DiffProvenance | null = null,
): Promise<never> {
  const outcome = gateOutcome({ checked: 0, findings: [], skipped }, 'gate', {
    noun: 'unit(s)',
  });
  // #940: `--format json` owns stdout (same rule as the scored path's
  // `machineStdout`), so the human banner goes to stderr or the document is
  // unparseable. The abstention itself is encoded in the JSON below.
  const say = opts.format === 'json' && !opts.postComment ? deps.err : deps.out;
  say(block(outcome.summaryLine));
  // #761: state the range, so "correctly abstained" and "wrong diff" differ.
  if (provenance) say(block(provenanceLine(provenance)));
  for (const line of PR_CHECK_ABSTAIN_REMEDIATION) say(line);
  const unverified = unverifiedCodePaths(skipped);
  if (unverified.length > 0) announceUnverifiedCode(unverified, say, deps);
  if (opts.postComment) {
    const coverage = { requested: null, found: false, parsed: false };
    await postStickyComment([], NO_TIER, deps, {
      checked: 0,
      abstained: false,
      coverage: {
        ...coverage,
        filesInReport: 0,
        unitsMatched: 0,
        unitsTotal: 0,
      },
      skipped,
      provenance,
    });
  }
  if (opts.format === 'json') {
    deps.out(
      ensureAscii(
        JSON.stringify(
          // #579: `skipped` is the denominator the abstention collapsed to.
          {
            findings: [],
            tier: 0,
            checked: 0,
            abstained: true,
            skipped,
            // #1748: `[]` on a nothing-to-check abstention, so the two exit-3
            // cases are told apart without parsing prose.
            unverified_code: unverified,
            // #761: `null` when no diff was resolved -- never absent, so a
            // reader can tell "not applicable" from "this producer is old".
            provenance,
          },
          null,
          2,
        ),
      ),
    );
  }
  throw new CliExitError(outcome.exitCode); // EXIT_ABSTAINED
}

/** Resolve the analyses-channel dir (test override, else repo-root default). */
function resolveAnalysesDir(
  override: string | undefined,
  deps: GuardianDeps,
): string {
  return override ?? defaultAnalysesDir(gitToplevel(deps));
}

// --- mutation (#486) ----------------------------------------------------------

interface MutationOptions {
  report?: string;
  reportOut?: string;
  repoRoot: string;
  runnerVersion?: string;
  vitestVersion?: string;
  json?: boolean;
  diff?: string;
  postComment?: boolean;
  postReport?: string;
  pool: string;
  timeoutMs: string;
}

/**
 * The mutation job's own sticky marker (#1380 gap 1). It is a separate job
 * from `pr-check`, so sharing guardian's comment would let one job overwrite
 * the other's verdict (plan assumption, 2026-09-17).
 */
export const MUTATION_MARKER = '<!-- canary-guardian-mutation -->';

/**
 * Stryker's wall-clock budget: 7 of the job's 10 minutes (D7), leaving room
 * for `npm ci`, the build and the upload.
 */
const DEFAULT_MUTATION_TIMEOUT_MS = 7 * 60 * 1000;

/** Read an installed package's version from `node_modules`; `null` if absent. */
function installedVersion(repoRoot: string, pkg: string): string | null {
  try {
    const manifest = readFileSync(
      join(repoRoot, 'ts', 'node_modules', pkg, 'package.json'),
      'utf-8',
    );
    const parsed: unknown = JSON.parse(manifest);
    if (!isRecord(parsed)) return null;
    const version = parsed['version'];
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}

/**
 * A `files` entry `mapStrykerReport` can walk: a `mutants` array whose every
 * mutant carries `location.start` and a string `mutatorName`, plus, if any, a
 * string `replacement` and a string-array `coveredBy` (#1568). Anything else would throw mid-mapping, and
 * an uncaught throw exits 1 -- which ADR 0009 reads as "survivors".
 */
function isMappableStrykerFile(file: unknown): boolean {
  const mutants = isRecord(file) ? file['mutants'] : undefined;
  return (
    Array.isArray(mutants) &&
    mutants.every(
      (m) =>
        isRecord(m) &&
        hasStart(m['location']) &&
        typeof m['mutatorName'] === 'string' &&
        ['undefined', 'string'].includes(typeof m['replacement']) &&
        (m['coveredBy'] === undefined || isStringArray(m['coveredBy'])),
    )
  );
}

const isStringArray = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** `testFiles` is optional, but each entry it has must list its tests. */
function hasMappableTestFiles(report: Record<string, unknown>): boolean {
  const testFiles = report['testFiles'];
  if (testFiles === undefined) return true;
  return (
    isRecord(testFiles) &&
    Object.values(testFiles).every(
      (f) =>
        isRecord(f) &&
        Array.isArray(f['tests']) &&
        f['tests'].every(
          (t) =>
            isRecord(t) &&
            typeof t['id'] === 'string' &&
            typeof t['name'] === 'string',
        ),
    )
  );
}

function hasStart(location: unknown): boolean {
  return isRecord(location) && isRecord(location['start']);
}

/**
 * Map a Stryker report file, or abstain with the reason it could not be.
 *
 * NOT diff-scoped: every mutant the supplied report contains is mapped, so a
 * repo-wide Stryker run maps to a repo-wide result. The command's description
 * says so rather than implying a scope this path does not apply.
 */
function mappedStrykerReport(
  path: string,
  repoRoot: string,
  excluded: string[],
  run?: RunProvenance,
): MutationReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf-8'));
  } catch (error) {
    return abstainedReport(
      `the stryker report at ${path} could not be read: ` +
        (error instanceof SyntaxError
          ? jsonErrorReason(error)
          : systemErrorReason(error)),
      excluded,
    );
  }
  if (!isRecord(parsed) || !isRecord(parsed['files'])) {
    return abstainedReport(
      `the stryker report at ${path} has no "files" map`,
      excluded,
    );
  }
  if (!Object.values(parsed['files']).every(isMappableStrykerFile)) {
    return abstainedReport(
      `the stryker report at ${path} has a file entry without a "mutants" ` +
        'list of located, named mutants with string fields',
      excluded,
    );
  }
  if (!hasMappableTestFiles(parsed)) {
    return abstainedReport(
      `the stryker report at ${path} has a "testFiles" entry without a ` +
        '"tests" list of string ids and names',
      excluded,
    );
  }
  const report = parsed as unknown as StrykerReport;
  if (run !== undefined) report.files = prefixPaths(report.files, 'ts/');
  const mapped = mapStrykerReport(report, {
    excludedTests: excluded,
    ...(run === undefined ? {} : { generated: run.generated }),
  });
  const suppressed = applyMutantSuppressions(
    mapped,
    mutatedSources(mapped, repoRoot),
  );
  return run === undefined
    ? suppressed
    : { ...suppressed, durationMs: run.durationMs };
}

/** What canary's own run adds to a report it maps (D5 evidence, SC-7). */
interface RunProvenance {
  generated: number;
  durationMs: number;
}

/**
 * Re-key a report Stryker wrote from `ts/` onto repo-relative paths. Without
 * this every finding reads `src/...`, and suppressions -- resolved against the
 * repo root -- silently never match.
 */
function prefixPaths<T>(
  files: Record<string, T>,
  prefix: string,
): Record<string, T> {
  // Null-prototype: a Stryker path is report text (`__proto__`, `constructor`).
  const out: Record<string, T> = Object.create(null);
  for (const [path, file] of Object.entries(files)) out[prefix + path] = file;
  return out;
}

/**
 * Read the mutated files so suppressions can be resolved (D9).
 *
 * A file that cannot be read contributes nothing: an unreadable source must
 * never clear a survivor by default.
 */
function mutatedSources(
  report: MutationReport,
  repoRoot: string,
): Record<string, string[]> {
  // Null-prototype: a Stryker path is report text (`__proto__`, `constructor`).
  const sources: Record<string, string[]> = Object.create(null);
  for (const finding of report.findings) {
    if (finding.path in sources) continue;
    try {
      sources[finding.path] = readFileSync(
        join(repoRoot, finding.path),
        'utf-8',
      ).split(/\r\n|\r|\n/);
    } catch {
      // Deliberately empty -- see the doc comment.
    }
  }
  return sources;
}

const VERDICTS = ['survivors', 'all-killed', 'abstained'];
const COUNTS = [
  'generated',
  'sampled',
  'untested',
  'killed',
  'survived',
  'noCoverage',
  'timeout',
] as const;

function isFinding(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v['path'] === 'string' &&
    typeof v['line'] === 'number' &&
    typeof v['mutator'] === 'string' &&
    typeof v['replacement'] === 'string' &&
    typeof v['status'] === 'string' &&
    isStringArray(v['coveredBy'])
  );
}

const isSuppressed = (s: unknown): boolean =>
  isRecord(s) && isFinding(s['finding']) && typeof s['reason'] === 'string';

/** The verdict, its reason and the tallies the headline prints. */
function hasMutationHeadline(v: Record<string, unknown>): boolean {
  return (
    VERDICTS.includes(v['verdict'] as string) &&
    ['undefined', 'string'].includes(typeof v['abstainReason']) &&
    COUNTS.every((k) => typeof v[k] === 'number')
  );
}

/** Every field `renderMutationReport` reads, with the type it reads it as. */
function isMutationReport(v: unknown): v is MutationReport {
  return (
    isRecord(v) &&
    hasMutationHeadline(v) &&
    Array.isArray(v['findings']) &&
    v['findings'].every(isFinding) &&
    Array.isArray(v['suppressed']) &&
    v['suppressed'].every(isSuppressed) &&
    isStringArray(v['excludedTests'])
  );
}

/**
 * Load a report `--report-out` saved, for the posting step (`--post-report`).
 *
 * That file sits in a workspace the PR's own tests just ran in, so it is read
 * as untrusted: anything malformed abstains rather than crashing, because an
 * uncaught throw exits 1 and ADR 0009 reads 1 as "survivors".
 */
function savedMutationReport(path: string): MutationReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf-8'));
  } catch (error) {
    return abstainedReport(
      `the mutation report at ${path} could not be read: ` +
        (error instanceof SyntaxError
          ? jsonErrorReason(error)
          : systemErrorReason(error)),
      [],
    );
  }
  return isMutationReport(parsed)
    ? parsed
    : abstainedReport(
        `the mutation report at ${path} could not be read: not a guardian mutation report`,
        [],
      );
}

/** `--timeout-ms`, falling back to the D7 default on anything not positive. */
function mutationTimeout(raw: string): number {
  const ms = Number(raw);
  return Number.isInteger(ms) && ms > 0 ? ms : DEFAULT_MUTATION_TIMEOUT_MS;
}

/**
 * Run Stryker on the PR's added lines and map what it reports (#486 slice 2).
 *
 * The runner guard comes first, so an install that cannot kill a mutant
 * (stryker-js#6210) abstains without reading a diff. The run uses the `forks`
 * pool, so no suite is excluded and the disclosure says so.
 */
async function runOnDiff(
  opts: MutationOptions,
  deps: GuardianDeps,
): Promise<MutationReport> {
  const runnerVersion =
    opts.runnerVersion ??
    installedVersion(opts.repoRoot, '@stryker-mutator/vitest-runner');
  const vitestVersion =
    opts.vitestVersion ?? installedVersion(opts.repoRoot, 'vitest');
  const verdict = runnerCompatibility(runnerVersion, vitestVersion);
  if (!verdict.compatible) return abstainedReport(verdict.reason!, []);

  const diff = readPrDiff(opts.diff ?? null, deps);
  const result = await runMutation(
    {
      tsRoot: join(opts.repoRoot, 'ts'),
      units: scopeDiff(diff.text),
      runnerVersion,
      vitestVersion,
      timeoutMs: mutationTimeout(opts.timeoutMs),
    },
    deps.mutationEngine,
  );
  if (result.restored.length > 0) {
    deps.err(degradationAnnotation(restoredNotice(result.restored)));
  }
  if (result.kind === 'abstained') return abstainedReport(result.reason, []);
  try {
    return mappedStrykerReport(result.reportPath, opts.repoRoot, [], {
      generated: result.generated,
      durationMs: result.durationMs,
    });
  } finally {
    rmSync(dirname(result.reportPath), { recursive: true, force: true });
  }
}

/**
 * Upsert the mutation sticky (#1380 gap 1). An abstention is posted too, so a
 * survivor comment from an earlier push cannot outlive the run that replaced
 * it. A failed post degrades loudly; the report is already in the job log.
 */
async function postMutationComment(
  report: MutationReport,
  deps: GuardianDeps,
): Promise<void> {
  const body = withinCommentBudget(
    `${MUTATION_MARKER}\n${renderMutationReport(report)}`,
    COMMENT_CHAR_BUDGET,
  );
  const ctx = prContextFromEnv(deps.env);
  if (ctx === null) {
    deps.out(`guardian: no PR context in env ${EM_DASH} comment not posted.`);
    return;
  }
  const client = deps.buildCommentClient(
    ctx[0],
    ctx[1],
    deps.env['GITHUB_TOKEN'] ?? '',
  );
  const res = await upsertStickyComment(
    client,
    body,
    MUTATION_MARKER,
    identityFromEnv(deps.env),
  );
  if (res.action === 'degraded' && res.notice) {
    deps.err(degradationAnnotation(res.notice));
    appendStepSummary(deps.env, res.notice);
  }
}

/**
 * Emit the mutation report (#486).
 *
 * Exit codes follow ADR 0009: 0 all-killed, 1 survivors, 3 abstained. Every
 * path through here ends in a report that states its denominator and discloses
 * any suites the run excluded.
 *
 * Without `--report` it runs Stryker on the diff's added lines. With one, it
 * maps whatever that run covered -- not narrowed to the diff -- and discloses
 * the thread-unsafe suites only when told the run used the `threads` pool.
 */
async function mutationCmd(
  opts: MutationOptions,
  deps: GuardianDeps,
): Promise<void> {
  const report =
    opts.postReport !== undefined
      ? savedMutationReport(opts.postReport)
      : opts.report === undefined
        ? await runOnDiff(opts, deps)
        : mappedStrykerReport(
            opts.report,
            opts.repoRoot,
            opts.pool === 'threads'
              ? threadUnsafeTests(join(opts.repoRoot, 'ts'))
              : [],
          );

  if (opts.reportOut !== undefined) {
    mkdirSync(dirname(opts.reportOut), { recursive: true });
    writeFileSync(
      opts.reportOut,
      ensureAscii(JSON.stringify(report, null, 2)),
      'utf-8',
    );
  }

  deps.out(
    opts.json
      ? ensureAscii(JSON.stringify(report, null, 2))
      : block(renderMutationReport(report)),
  );
  if (opts.postComment) await postMutationComment(report, deps);
  throw new CliExitError(mutationExitCode(report));
}
interface PrCheckOptions {
  diff?: string;
  heuristicExclude?: string[];
  coverage?: string;
  baseCoverage?: string;
  format: string;
  config?: string;
  gate?: string;
  postComment?: boolean;
  emitAnalysis?: boolean;
  analysesDir?: string;
}

/**
 * The `--gate` override, held to the same rule as the config gate: anything
 * outside {soft, hard} warns loudly and falls back to the configured gate.
 * Unchecked, a typo such as `--gate hrad` reached `computeExitCode`, which
 * reads every non-`hard` value as soft -- a hard gate disabled in silence.
 */
function gateOverride(
  raw: string | undefined,
  configGate: string,
  deps: GuardianDeps,
): string {
  if (raw === undefined) return configGate;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'soft' || normalized === 'hard') return normalized;
  deps.err(
    `WARNING: guardian --gate must be 'soft' or 'hard', got "${text(raw)}"; ` +
      `using the configured gate (${text(configGate)})`,
  );
  return configGate;
}

async function prCheckCmd(
  opts: PrCheckOptions,
  deps: GuardianDeps,
): Promise<void> {
  const [config, warning] = loadGuardianConfig(opts.config);
  if (warning !== null) {
    // SC-8: surface the malformed-config warning loudly, never silently.
    deps.err(`WARNING: ${configWarning(warning)}`);
  }

  // OT-5: while pr.enabled == false, `--post-comment` skips the PR surface
  // entirely (no diff scoped, no comment posted, exit 0).
  if (opts.postComment && !config.pr_enabled) {
    deps.out(`guardian: pr.enabled is false ${EM_DASH} skipping PR surface.`);
    throw new CliExitError(0);
  }

  const effectiveGate = gateOverride(opts.gate, config.pr_gate, deps);

  // #369: in CI an omitted `--diff` resolves the PR diff from the base ref;
  // the working-tree fallback is empty on a clean checkout.
  const resolvedDiff = readPrDiff(opts.diff ?? null, deps);
  const diffText = resolvedDiff.text;
  const units = scopeDiff(diffText);
  warnIfEmptyCiDiff(resolvedDiff, units.length, deps);

  // #761: capture what the diff was taken between, BEFORE the skip/test/
  // type-only filters run — `fileCount` is the size of the surface guardian was
  // handed, which is the number a reviewer can check against their own PR.
  // Populated even for an explicit `--diff` (where `base` is unknowable): the
  // merge-ref warning and the file count are exactly what was missing on
  // the consumer run that surfaced #761, which passed `--diff` from a file.
  // #883: a diff taken to the PR head is the PR's own, so it is not widened.
  const headSha = resolvedDiff.head ?? resolveHeadSha(deps);
  const mergeRef = detectMergeRef(headSha, deps);
  const provenance: DiffProvenance = {
    base: resolvedDiff.base,
    head: headSha,
    origin: resolvedDiff.origin,
    fileCount: units.length,
    ...(mergeRef ? { mergeRef: true } : {}),
  };
  if (mergeRef) {
    // Loud, because it invalidates every count downstream — but non-blocking:
    // the caller owns the checkout, so guardian reports and carries on.
    deps.err(degradationAnnotation(MERGE_REF_NOTICE));
    appendStepSummary(deps.env, MERGE_REF_NOTICE);
  }

  // SC-2: drop docs/config-only units matching skipGlobs.
  const [keptSkip, skipped] = filterSkipped(units, config.skip_globs);
  // FIX A: drop test-path units -- a test does not itself need a test.
  const [keptTest, testUnits] = filterTestUnits(keptSkip);
  // #565: drop test *support* units -- a conftest / fixture module is the
  // harness the tests run inside, so no test can cover it at any tier.
  const [keptSupport, supportUnits] = filterTestSupportUnits(keptTest);
  // #562: drop modules with no runtime content -- an interface cannot be
  // executed, so its uncovered lines are a finding no test could ever satisfy.
  // `.` (cwd), matching the repoRoot convention `resolveCoverageWithInput`
  // already uses for the heuristic tier's own file reads.
  const [keptTyped, typeOnlyUnits] = filterTypeOnlyUnits(keptSupport, '.');
  // FIX 2: drop pure re-export/barrel files.
  const reexportPaths = findReexportOnly(diffText);
  const barrelUnits = keptTyped.filter((u) => reexportPaths.has(u.path));
  const keptBarrel = keptTyped.filter((u) => !reexportPaths.has(u.path));
  // #928: the heuristic tier's source floor (#413) applies to coverage units
  // too; a config/data file can never match a coverage report.
  const nonSourceUnits = keptBarrel.filter((u) => !isSourcePath(u.path));
  const kept = keptBarrel.filter((u) => isSourcePath(u.path));

  // Advisory weak-test findings for added tests that assert nothing.
  const weakFindings = config.weak_tests
    ? buildWeakTestFindings(testUnits, diffText)
    : [];

  // #582: build the skip list ONCE, above the abstain exit, so both paths carry
  // the same denominator; the heuristic-noise class is appended below.
  const preCoverageSkips = prCheckSkipEntries(
    skipped,
    testUnits,
    barrelUnits,
    supportUnits,
    typeOnlyUnits,
    nonSourceUnits,
  );

  if (kept.length === 0 && weakFindings.length === 0) {
    await abstainPrCheck(preCoverageSkips, opts, deps, provenance);
  }

  const { results, coverage } = resolveCoverageWithInput(kept, {
    coveragePath: opts.coverage ?? null,
    // #320: under a hard gate the graph tier requires a DIRECT test->source edge
    // (depth 1); soft stays unbounded. An explicit config value wins.
    graphMaxDepth: effectiveGraphDepth(config, effectiveGate),
    // #883 / ADR 0024: uninstrumented trees leave the coverage denominator.
    coverageExempt: coverageExemptMatcher(
      config.coverage_exempt.map((e) => e.glob),
    ),
  });
  // #413: drop uncovered HEURISTIC verdicts on paths a naming heuristic can
  // never judge (non-source, or an excluded glob). Coverage/graph-verified
  // verdicts on the same paths are real evidence and survive.
  const [scoredResults, noiseResults] = filterHeuristicNoise(
    results,
    opts.heuristicExclude ?? config.heuristic_exclude,
  );
  // #606: the second coverage question — did coverage go DOWN on a unit this
  // PR touches? Run over the same `kept` units the ladder scored, so the two
  // denominators are the same surface. With no base artifact this returns no
  // deltas and a state that says so, which the notice below reports loudly.
  const { deltas, state: coverageDelta } = resolveCoverageDelta(kept, {
    baseCoveragePath: opts.baseCoverage ?? null,
    headCoveragePath: opts.coverage ?? null,
  });

  const findings = [
    ...applySuppressions(buildFindings(scoredResults)),
    ...buildRegressionFindings(deltas),
    ...weakFindings,
  ];

  // The complete skip list for this run: the pre-coverage filters plus the
  // heuristic-noise class the ladder just revealed.
  const allSkips: SkipEntry[] = [
    ...preCoverageSkips,
    ...heuristicSkipEntries(noiseResults.map((r) => r.unit.path)),
  ];

  // #413: if the heuristic filter consumed every scorable unit, report it as a
  // SKIP rather than rendering an empty "0 unaddressed" report -- an adopter
  // must be able to tell "nothing was judgeable" from "everything passed".
  if (scoredResults.length === 0 && findings.length === 0) {
    await abstainPrCheck(allSkips, opts, deps, provenance);
  }

  // SC-5 (PR half): resolve the requested tier against actual capability. No
  // agent runtime exists (default NoAgentProbe), so any `pr.tier > 0` drops to
  // tier 0 with a LOUD degradation notice.
  const resolution = resolveTier(config.pr_tier);
  if (resolution.degraded_notice) {
    deps.out(degradationAnnotation(resolution.degraded_notice));
    appendStepSummary(deps.env, resolution.degraded_notice);
  }

  // #761: the run judged units but VERIFIED no coverage, and every finding is a
  // naming guess. That is an abstention on the coverage denominator — a
  // different test from the findings-eligible one the two `abstainPrCheck`
  // calls above make, and the one that consumer run needed. It does not exit
  // through `abstainPrCheck`: those findings are worth showing, so the run keeps
  // every surface and changes only its headline and its exit code.
  // #1305: so is checking no unit and finding only weak tests (findings > 0 here).
  const abstained =
    isCoverageAbstention(coverage, findings) ||
    (scoredResults.length === 0 &&
      findings.every((f) => f.kind === 'weak-test'));

  // Compute the gate result once, up front: the emitted record carries it and it
  // is the process exit at the end (SC-4 -- emit never changes the exit logic).
  const exitCode = abstained
    ? EXIT_ABSTAINED
    : computeExitCode(findings, effectiveGate);

  // #554: every surface below carries the coverage-input state, so a run that
  // never saw a coverage report cannot present as one that checked and passed.
  const gateMeta: GateMeta = {
    checked: scoredResults.length,
    abstained,
    coverage,
    // #606: the delta's own denominator, so "no regressions" can never be read
    // as "compared and clean" on a run that compared nothing.
    coverageDelta,
    // #761: the endpoints every count above is scoped by.
    provenance,
    // #582: `checked` is the numerator of a fraction whose denominator was
    // never printed. This is the rest of it.
    skipped: allSkips,
  };
  // #606: the delta degradation rides the exact same surfaces as the coverage
  // one — a head-only run is as blind about regressions as a report-less run is
  // about coverage, and must be as loud.
  const notices = [
    coverageDegradedNotice(coverage),
    coverageDeltaNotice(coverageDelta),
  ];
  // `--format json` owns stdout: a `::warning::` line there would make the
  // document unparseable, so the annotation goes to stderr on that path. Both
  // streams are scanned for workflow commands, so CI still sees it.
  const machineStdout =
    !opts.postComment && !opts.emitAnalysis && opts.format === 'json';
  for (const notice of notices) {
    if (!notice) continue;
    (machineStdout ? deps.err : deps.out)(degradationAnnotation(notice));
    appendStepSummary(deps.env, notice);
  }

  let commentPosted = false;
  if (opts.emitAnalysis) {
    // SC-10 producer half: write ONE record to the analyses channel. On an
    // unavailable channel `emitAnalysis` returns a LOUD notice and we fall back
    // to the sticky comment -- the record is never silently dropped.
    const analysesDir = resolveAnalysesDir(opts.analysesDir, deps);
    const res = emitAnalysis(findings, {
      analysesDir,
      ref: resolveAnalysisRef(deps),
      gate: effectiveGate,
      effective_tier: resolution.effective,
      degraded_notice: resolution.degraded_notice,
      exit_code: exitCode,
      checked: scoredResults.length,
      // #761: a coverage abstention DOES reach emit — unlike the
      // findings-eligible abstention, it keeps its findings, so a machine
      // consumer must see the flag rather than infer a result from the array.
      abstained,
      coverage,
      skipped: allSkips,
      // #761: the archived artifact is where an inflated diff gets diagnosed
      // long after the run, so it carries the endpoints too.
      provenance,
    });
    if (res.action === 'emitted') {
      deps.out(
        `guardian: wrote analysis record ${RIGHT_ARROW} ${text(res.path)}`,
      );
    } else {
      // LOUD fallback: `::warning::` + step-summary + stderr, then the Phase-2
      // sticky comment so findings stay visible (SC-10 fallback).
      deps.out(degradationAnnotation(res.notice!));
      appendStepSummary(deps.env, res.notice!);
      deps.err(text(res.notice!));
      await postStickyComment(findings, resolution, deps, gateMeta);
      commentPosted = true;
    }
  }

  if (opts.postComment && !commentPosted) {
    // Explicit `--post-comment`: post/upsert unless the SC-10 fallback already
    // posted this run.
    await postStickyComment(findings, resolution, deps, gateMeta);
  } else if (!opts.emitAnalysis && !opts.postComment) {
    // Local, non-posting default: render to stdout in `--format`.
    deps.out(
      renderFindings(
        findings,
        opts.format,
        resolution.effective,
        resolution.degraded_notice,
        gateMeta,
        blobBaseFromEnv(deps.env),
      ),
    );
  }

  throw new CliExitError(exitCode);
}

// --- author-plan --------------------------------------------------------------

/**
 * Build Tier-0 `untested-new-code` findings from `diffText` using the SAME
 * pipeline as `pr-check` (scope -> skip/test/re-export filters -> resolve
 * coverage -> build/suppress findings). Agent-free (SC-11).
 */
function buildGaps(
  diffText: string,
  config: GuardianConfig,
  coveragePath: string | null,
  graphMaxDepth: number | null,
): GuardianFinding[] {
  const units = scopeDiff(diffText);
  const [keptSkip] = filterSkipped(units, config.skip_globs);
  const [keptTest] = filterTestUnits(keptSkip);
  // #565: never hand the authoring tier a conftest/fixture module either -- a
  // generated "test for the fixture" is exactly the inversion the gate exists
  // to prevent, except it also writes a file (measured: this surface proposed
  // `scripts/otel_bootstrap/test_conftest_otel.py`).
  const [keptSupport] = filterTestSupportUnits(keptTest);
  // #562: nor a type-only module -- measured, this surface proposed writing
  // `src/ConfirmModal/types.test.ts` to test an interface, a file whose only
  // possible content is an assertion about nothing.
  const [keptTyped] = filterTypeOnlyUnits(keptSupport, '.');
  const reexportPaths = findReexportOnly(diffText);
  const kept = keptTyped.filter((u) => !reexportPaths.has(u.path));
  if (kept.length === 0) return [];
  const results = resolveCoverage(kept, { coveragePath, graphMaxDepth });
  // #413: never hand the authoring tier a heuristic FP -- a generated "test" for
  // a config dotfile is worse noise than the finding was.
  const [scored] = filterHeuristicNoise(results, config.heuristic_exclude);
  return applySuppressions(buildFindings(scored));
}

/** Serialize a {@link GeneratedTest} intent for the SKILL (JSON-safe). */
function intentDict(intent: GeneratedTest): Record<string, unknown> {
  return {
    path: intent.gap.path,
    unit: intent.gap.unit,
    target_path: intent.target_path,
    requirement: intent.requirement,
    status: intent.status,
    written_path: intent.written_path,
    skip_reason: intent.skip_reason,
  };
}

interface AuthorPlanOptions {
  diff?: string;
  coverage?: string;
  config?: string;
  json?: boolean;
}

/**
 * author-plan's denominator decision (#508): an empty diff must not read as
 * "examined nothing, so do not block" (#456). ADVISORY, not a gate: exit stays
 * 0 and stdout one parseable object; `checked`/`abstained` ride the payload and
 * the loud line goes to stderr.
 */
function authorPlanOutcome(
  checked: number,
  results: readonly unknown[],
  deps: GuardianDeps,
): GateOutcome {
  const outcome = gateOutcome({ checked, findings: [...results] }, 'advisory', {
    noun: 'gap(s)',
  });
  if (outcome.abstained) {
    deps.err(
      `${text(outcome.summaryLine)} guardian author-plan scoped zero coverage ` +
        'gaps, so "nothing to author" here means nothing was EXAMINED, not ' +
        'that everything is covered. Confirm the diff is non-empty and that ' +
        'skipGlobs is not filtering every path.',
    );
  }
  return outcome;
}

function authorPlanCmd(opts: AuthorPlanOptions, deps: GuardianDeps): void {
  const [config, warning] = loadGuardianConfig(opts.config);
  if (warning !== null) {
    deps.err(`WARNING: ${configWarning(warning)}`);
  }

  const diffText = readDiff(opts.diff ?? null, deps);
  const gaps = buildGaps(
    diffText,
    config,
    opts.coverage ?? null,
    // #320: author-plan is the pre-commit authoring surface -- use the same
    // gate-derived graph depth the pre-commit hook computes (preCommit.gate).
    effectiveGraphDepth(config, config.precommit_gate),
  );

  const requested = config.precommit_author_tests ? 2 : 0;
  const effective = resolveTier(
    requested,
    new InSessionAgentProbe(deps.env),
  ).effective;

  // FIX 6: resolve the repo root from the git top-level (not cwd), so the
  // collision check and sentinel lookup stay root-relative from a subdirectory.
  const repoRoot = gitToplevel(deps);
  const ctx = new AuthoringContext(config.precommit_author_tests, effective, {
    is_fork: isForkContext(deps.env),
    repo_root: repoRoot,
    // #456: HEAD-stamped, so the guard expires on the next commit by itself.
    authored_sentinel_present: authoredSentinelActive(deps, repoRoot),
  });
  const results = deps.makeAgentTier().author_tests(gaps, ctx);
  const decision = decideBlock(results);

  const outcome = authorPlanOutcome(gaps.length, results, deps);

  const payload = {
    intents: results.map(intentDict),
    block: {
      block: decision.block,
      message: decision.message,
      authored_count: decision.authored_count,
    },
    checked: gaps.length,
    abstained: outcome.abstained,
  };
  deps.out(ensureAscii(JSON.stringify(payload, null, 2)));
}

// --- mark-authored ------------------------------------------------------------

interface MarkAuthoredOptions {
  path: string[];
}

/**
 * Record the authored paths in the loop-guard sentinel, stamped with the HEAD
 * they were authored at (#456).
 *
 * The `HEAD <sha>` header is what makes the guard self-expiring: `author-plan`
 * honors it only while `HEAD` still matches, so the human's review commit clears
 * it implicitly. When `HEAD` cannot be resolved (a repo with no commits, or no
 * git at all) the header is omitted -- an unstamped sentinel reads as malformed
 * and FAILS OPEN, which is the safe direction.
 */
function markAuthoredCmd(opts: MarkAuthoredOptions, deps: GuardianDeps): void {
  const root = gitToplevel(deps);
  const sentinel = authoredSentinelPath(deps, root);
  mkdirSync(dirname(sentinel), { recursive: true });
  const head = headSha(deps, root);
  const header = head === null ? '' : `HEAD ${head}\n`;
  const body = header + opts.path.map((p) => `${p}\n`).join('');
  writeFileSync(sentinel, body, 'utf-8');
  deps.out(
    `guardian: recorded ${opts.path.length} authored path(s) ${RIGHT_ARROW} ${text(sentinel)}`,
  );
}

// --- watch --------------------------------------------------------------------

interface WatchOptions {
  interval: number;
  suite: string;
  dbUrl?: string;
}

async function watchCmd(opts: WatchOptions, deps: GuardianDeps): Promise<void> {
  deps.out(
    `${pc.cyan('Guardian watch mode')} ${EM_DASH} polling every ${opts.interval}s. Ctrl+C to stop.`,
  );
  try {
    for (;;) {
      deps.out(pc.dim('Polling for new merges...'));
      await deps.sleep(opts.interval);
    }
  } catch (exc) {
    if (exc instanceof WatchInterruptError) {
      deps.out(`\n${pc.yellow('Watch stopped.')}`);
      return;
    }
    throw exc;
  }
}

// --- assembly -----------------------------------------------------------------

/**
 * Parse a strictly positive integer option. A bare `Number.parseInt` lets
 * `abc` through as `NaN` (and `0`/`-1` through as-is): `precision --days abc`
 * then crashed with `RangeError: Invalid time value`, and `watch --interval
 * abc` polled with a zero delay. Throwing `InvalidArgumentError` turns both
 * into a commander usage error, which exits 2.
 */
function parsePositiveInt(value: string, max: number): number {
  const n = Number(value.trim());
  if (!Number.isInteger(n) || n <= 0) {
    throw new InvalidArgumentError(
      `must be a positive integer, got "${value}"`,
    );
  }
  if (n > max) {
    throw new InvalidArgumentError(`must be at most ${max}, got "${value}"`);
  }
  return n;
}

/**
 * Upper bounds the consumers can actually hold. A positive integer is not
 * enough: `precision --days 1000000000` pushed the window start past the Date
 * range (the same `RangeError` the parser exists to prevent), and `watch
 * --interval 2147484` overflowed setTimeout's 32-bit millisecond delay, which
 * Node clamps to 1 ms -- the zero-delay poll loop again.
 */
const MAX_PRECISION_DAYS = 36_500; // a century of merged PRs
const MAX_WATCH_INTERVAL_SECS = Math.floor((2 ** 31 - 1) / 1000);

/** Collect a repeatable option value into an array (commander pattern). */
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

/**
 * Build a fresh `guardian` command wired to `depsInit` (process-backed defaults
 * fill any gap). Every subcommand uses `.exitOverride()` so a usage error throws
 * a `CommanderError` rather than terminating the process -- tests read the exit
 * code from the thrown error (or from {@link CliExitError} for business exits).
 */
export function createGuardianCommand(
  depsInit: Partial<GuardianDeps> = {},
): Command {
  const deps: GuardianDeps = { ...defaultDeps(), ...depsInit };

  const program = new Command('guardian');
  program
    .description('Watch API changes and analyze test impact.')
    .exitOverride(normalizeUsageExit);

  program
    .command('analyze')
    .description(
      'Analyze API diff for a commit and emit a test impact summary.',
    )
    .argument('[commit]', 'Commit SHA to analyze.')
    .option('--pr <pr>', 'GitHub PR URL to analyze.')
    .option('--spec-before <path>', 'Path to OpenAPI spec before the change.')
    .option('--spec-after <path>', 'Path to OpenAPI spec after the change.')
    .addOption(
      new Option('-s, --suite <suite>', 'Test suite name.').default('api'),
    )
    .option('--coverage <path>', 'Path to coverage-report.json.')
    .option('--dry-run', 'Print summary to stdout only.')
    .option('--json')
    .option(
      '--emit-diff <path>',
      'Write a machine-readable api-delta.json to PATH.',
    )
    .addOption(new Option('--db-url <url>').env('CANARY_HISTORY_DB_URL'))
    .action((commit: string | undefined, opts: AnalyzeOptions) => {
      analyzeCmd(commit, opts, deps);
    });

  program
    .command('validate-coverage')
    .description('Validate a coverage-json file against the producer contract.')
    .argument('<path>', 'Path to a coverage-json file to validate.')
    .option('--strict', 'Treat warnings as failures (exit 1).')
    .option('--json', 'Emit problems as JSON.')
    .action((path: string, opts: ValidateCoverageOptions) => {
      validateCoverageCmd(path, opts, deps);
    });

  program
    .command('harden-gate')
    .description(
      'Promote the guardian gate to hard (require its status check).',
    )
    .option('--apply', 'Register the required check (default: dry-run).')
    .addOption(
      new Option('--repo <repo>', 'owner/repo.').env('GITHUB_REPOSITORY'),
    )
    .addOption(
      new Option('--branch <branch>', 'Branch to protect.').default('main'),
    )
    .addOption(
      new Option(
        '--check <check>',
        'Status-check context to require (the guardian workflow job).',
      ).default('guardian'),
    )
    .addOption(
      new Option('--token <token>', 'Admin token for --apply.').env(
        'GITHUB_TOKEN',
      ),
    )
    .option('--force', 'Skip the check-context-exists verification (risky).')
    .action(async (opts: HardenGateOptions) => {
      await hardenGateCmd(opts, deps);
    });

  program
    .command('precision')
    .description(
      'Derive guardian finding precision (TP / (TP + FP)) from merged PRs, ' +
        'with its sample size (ADR 0025).',
    )
    .addOption(
      new Option('--repo <repo>', 'owner/repo.').env('GITHUB_REPOSITORY'),
    )
    .addOption(
      new Option('--days <n>', 'Merged-PR window in days.')
        .default(14)
        .argParser((v) => parsePositiveInt(v, MAX_PRECISION_DAYS)),
    )
    .option('--json', 'Emit the report as JSON (precision null = unknown).')
    .action(async (opts: PrecisionOptions) => {
      await precisionCmd(opts, deps);
    });

  program
    .command('pr-check')
    .description('Tier 0 deterministic PR guardian: scope, resolve, gate.')
    .option(
      '--diff <diff>',
      "Diff file, '-' for stdin, or omit to auto-resolve: the PR diff " +
        '(`<base>...HEAD`) in CI, else the local working-tree `git diff`.',
    )
    .option('--coverage <path>', 'Coverage report path (lcov/json).')
    .option(
      '--base-coverage <path>',
      "Coverage report for the PR's BASE ref (#606). Enables coverage-" +
        'regression findings on touched units. Without it the run degrades ' +
        'LOUDLY to head-only — it never silently reports no regressions.',
    )
    .addOption(
      new Option('--format <fmt>', 'comment|json|text').default('comment'),
    )
    .option(
      '--config <path>',
      'Config file (default: canary.config.json, else harness.config.json).',
    )
    .option('--gate <gate>', 'Override config gate: soft|hard')
    .option(
      '--heuristic-exclude <glob>',
      'Glob whose paths never produce a heuristic-tier finding (repeatable). ' +
        'Replaces canary.guardian.pr.heuristicExclude for this run. ' +
        'Coverage/graph-verified findings are unaffected.',
      (value: string, previous?: string[]) => [...(previous ?? []), value],
    )
    .option(
      '--post-comment',
      'Post/update the sticky PR comment via the GitHub API (CI).',
    )
    .option(
      '--emit-analysis',
      'Write the finding record to .canary/analyses/, or .harness/analyses/ ' +
        'in a harness repo; falls back LOUDLY to the sticky comment ' +
        'when the folder is unavailable.',
    )
    .addOption(
      new Option(
        '--analyses-dir <dir>',
        'Override the analyses dir (tests).',
      ).hideHelp(),
    )
    .action(async (opts: PrCheckOptions) => {
      await prCheckCmd(opts, deps);
    });

  program
    .command('mutation')
    .description(
      'Advisory mutation report: which mutated lines a test covers but would ' +
        "not fail on. Runs Stryker on the diff's added lines under ts/src " +
        '(capped at 150 mutants), or maps a supplied report. ' +
        'Exit 0 all-killed, 1 survivors, 3 abstained.',
    )
    .option(
      '--diff <diff>',
      "Diff file, '-' for stdin, or omit for the PR diff in CI (else `git diff`).",
    )
    .option(
      '--report <path>',
      'Map an existing StrykerJS JSON report instead of running Stryker. ' +
        'It is not narrowed to the diff.',
    )
    .addOption(
      new Option(
        '--pool <pool>',
        "The vitest pool the --report run used; 'threads' discloses the suites it had to exclude.",
      )
        .choices(['forks', 'threads'])
        .default('forks'),
    )
    .option(
      '--report-out <path>',
      'Write the guardian mutation report as JSON (the CI artifact).',
    )
    .option(
      '--post-comment',
      'Upsert the report as its own sticky PR comment (separate from pr-check).',
    )
    .option(
      '--post-report <path>',
      'Re-emit a report --report-out saved, running nothing: lets CI post from ' +
        "a step that never ran the PR's tests.",
    )
    .addOption(
      new Option(
        '--timeout-ms <ms>',
        'Wall-clock budget for the Stryker run.',
      ).default(String(DEFAULT_MUTATION_TIMEOUT_MS)),
    )
    .addOption(new Option('--repo-root <dir>', 'Repository root.').default('.'))
    .addOption(
      new Option(
        '--runner-version <version>',
        'Installed @stryker-mutator/vitest-runner version (tests/CI probe).',
      ).hideHelp(),
    )
    .addOption(
      new Option(
        '--vitest-version <version>',
        'Installed vitest version (tests/CI probe).',
      ).hideHelp(),
    )
    .option('--json', 'Emit the mutation report as JSON.')
    .action(async (opts: MutationOptions) => {
      await mutationCmd(opts, deps);
    });

  program
    .command('author-plan')
    .description('Emit the at-desk authoring plan (intents + block decision).')
    .option(
      '--diff <diff>',
      "Diff file, '-' for stdin, or omit to use `git diff`.",
    )
    .option('--coverage <path>', 'Coverage report path (lcov/json).')
    .option(
      '--config <path>',
      'Config file (default: canary.config.json, else harness.config.json).',
    )
    .option('--json')
    .action((opts: AuthorPlanOptions) => {
      authorPlanCmd(opts, deps);
    });

  program
    .command('mark-authored')
    .description('Write the guardian loop-guard sentinel with authored paths.')
    .option(
      '--path <path>',
      'An authored test path (repeatable). Recorded one per line.',
      collect,
      [] as string[],
    )
    .action((opts: MarkAuthoredOptions) => {
      markAuthoredCmd(opts, deps);
    });

  program
    .command('watch')
    .description(
      'Poll for new merges and analyze each (local dev / CI fallback).',
    )
    .addOption(
      new Option('--interval <secs>', 'Polling interval in seconds.')
        .default(300)
        .argParser((v) => parsePositiveInt(v, MAX_WATCH_INTERVAL_SECS)),
    )
    // Python's `watch` declares `--suite` with NO `-s` short form (unlike
    // `analyze`); adding `-s` here would accept an invocation Python rejected.
    .addOption(new Option('--suite <suite>').default('api'))
    .addOption(new Option('--db-url <url>').env('CANARY_HISTORY_DB_URL'))
    .action(async (opts: WatchOptions) => {
      await watchCmd(opts, deps);
    });

  // Propagate the exit-override to every subcommand so their usage errors throw
  // rather than exit the process (mirrors the root override for the CLI wave).
  for (const sub of program.commands) {
    sub.exitOverride(normalizeUsageExit);
  }

  return program;
}
