/**
 * Top-level `canary` command handlers (recommend, frameworks, feedback, run,
 * init, setup, migrate, review-test, flake-check, heal-test, version, upgrade,
 * overlay,
 * doctor, ticket-update). The commander wiring (options/args/defaults) lives in
 * `cli.ts`; these functions are the thin handlers it dispatches to.
 *
 * Conventions mirror `guardian/cli.ts`: `CliExitError` for business exits,
 * `jsonIndent2` for `json.dumps(indent=2)`, picocolors for rich markup (color
 * strips on a non-TTY sink so plain text is byte-exact), and output glyphs as
 * `\u{...}` escapes emitted verbatim.
 */

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

import pc from 'picocolors';

import { CliExitError, MARKDOWN_VIEW, jsonIndent2 } from './cli-common.js';
import { gatherAdoptionReport } from './core/adoption.js';
import { migrateErrorExit } from './core/deploy-manifest.js';
import { block, runnerOutput, text, visible } from './core/hardening/human.js';
import { jsonErrorReason, systemErrorReason } from './core/hardening/index.js';
import {
  EXIT_ABSTAINED,
  errnoCode,
  gateOutcome,
  skippedSuffix,
  type GateResult,
  type SkipEntry,
} from './core/gate-result.js';
import { promotionVerdict } from './core/promotion-verdict.js';
import {
  scanVacuity,
  type VacuityFinding,
  vacuityOutcome,
} from './core/vacuity-scanner.js';
import * as scanBaseline from './core/scan-baseline-run.js';
import { ckInitCmd } from './company-knowledge-cli.js';
import { extractFrameworkHint } from './core/classifier.js';
import { extractPromptLanguages } from './core/prompt-languages.js';
import { VALID_CATEGORIES, buildFeedback } from './core/feedback.js';
import {
  OverlayNotFound,
  listOverlays,
  resolveOverlay,
} from './core/overlays.js';
import { frameworkForPath } from './core/static-linter.js';
import { SCANNABLE_DESC, collectTestFiles, isDir } from './core/test-files.js';
import type { LintFinding } from './core/static-linter.js';
import {
  DRY_RUN_REASON,
  NO_JIRA_STEP_REASON,
  RunSummary,
} from './core/ticket-updater.js';
import type { UpdateResult } from './core/ticket-updater.js'; // canary:allow-untested type-only import, erased at compile time so no test can execute it
import { renderBanner } from './ui/banner.js';
import {
  ARROW,
  CHECK,
  CHECK_MARK,
  CROSS,
  EM_DASH,
  HAMMER,
  NEXT,
  REDX,
  ROCKET,
  WARN,
  WRENCH,
  type MainDeps,
} from './main-deps.js';

/**
 * The npm package Canary ships as. The former pipx/PyPI distribution
 * (`canary-test-ai`) was discontinued when the engine moved to TypeScript —
 * upgrading through it cannot succeed, so `upgrade` targets npm only.
 */
const NPM_PACKAGE = 'canary-test-cli';

function resolveVersion(deps: MainDeps): string {
  try {
    return deps.pkgVersion();
  } catch {
    return 'unknown';
  }
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

// --- recommend ---------------------------------------------------------------

interface RecommendOptions {
  json?: boolean;
}

export function recommendFrameworkCmd(
  promptText: string,
  opts: RecommendOptions,
  deps: MainDeps,
): void {
  const classifier = deps.makeClassifier();
  const recommender = deps.makeRecommender();

  const classification = classifier.classify(promptText);
  // The prompt's own language words stand in for project metadata, so
  // "unit test a python function" ranks pytest over vitest (#1952).
  const languages = extractPromptLanguages(promptText);
  const results = recommender.recommend(
    classification,
    languages.length > 0 ? { detected_languages: languages } : null,
    extractFrameworkHint(promptText),
  );
  const result =
    results[0] ??
    ({
      framework: null as string | null,
      file_extension: 'ts',
      reason: ['No matching framework found'],
    } as {
      framework: string | null;
      file_extension: string;
      reason: string[];
      warning?: string;
      license?: string | null;
    });
  const alternatives = results.slice(1).map((r) => r.framework);

  if (opts.json) {
    const execInfo =
      (deps.makeRegistry().executionInfo(result.framework as string) as {
        execution_command?: string | null;
        ci_flags?: string[];
      } | null) ?? {};
    const payload: Record<string, unknown> = {
      status: 'success',
      test_type: classification.test_type,
      framework: result.framework,
      file_extension: result.file_extension,
      execution_command: execInfo.execution_command ?? null,
      ci_flags: execInfo.ci_flags ?? [],
      reasoning: result.reason,
      alternatives,
    };
    if ((result as { warning?: string }).warning) {
      payload['license'] = (result as { license?: string | null }).license;
      payload['warning'] = (result as { warning?: string }).warning;
    }
    deps.out(jsonIndent2(payload));
    return;
  }

  deps.out(`${pc.bold(pc.green(`${CHECK_MARK} Canary Recommendation`))}\n`);
  deps.out(`${pc.bold('Test Type:')} ${text(classification.test_type)}`);
  deps.out(
    `${pc.bold('Framework:')} ${result.framework === null ? 'None' : text(result.framework)}`,
  );
  deps.out(`\n${pc.bold('Reasoning:')}`);
  for (const r of result.reason) deps.out(` - ${text(r)}`);
  if ((result as { warning?: string }).warning) {
    deps.out(
      `\n${pc.yellow(`${WARN} License: ${text((result as { warning?: string }).warning)}`)}`,
    );
  }
  if (alternatives.length) {
    deps.out(`\n${pc.bold('Alternatives:')} ${text(alternatives.join(', '))}`);
  }
}

// --- frameworks --------------------------------------------------------------

interface FrameworksOptions {
  json?: boolean;
}

export function listFrameworksCmd(
  opts: FrameworksOptions,
  deps: MainDeps,
): void {
  const summaries = deps.makeRegistry().summaries();

  if (opts.json) {
    deps.out(jsonIndent2({ frameworks: summaries }));
    return;
  }

  deps.out(`${pc.bold(pc.green('Canary Frameworks'))}\n`);
  for (const f of summaries) {
    const tier = f.tier || 'catalog';
    // Inline pc.* calls, not a style table, so the #1966 guard can see them.
    deps.out(
      `${pc.bold(text(f.name))} ` +
        (tier === 'full'
          ? pc.green(text(tier))
          : tier === 'executable'
            ? pc.cyan(text(tier))
            : tier === 'catalog'
              ? pc.yellow(text(tier))
              : pc.white(text(tier))) +
        (f.status ? ` ${pc.dim(`(${text(f.status)})`)}` : '') +
        ` ${EM_DASH} ${text(f.category || 'n/a')}`,
    );
    deps.out(`  run: ${text(f.execution_command || '(no run command)')}`);
    if (f.ci_flags.length) {
      deps.out(`  ci:  ${text(f.ci_flags.join(' '))}`);
    }
  }
  deps.out(
    `\n${pc.dim(`tier: full=scaffold+run \u{00b7} executable=run only \u{00b7} catalog=listed only.`)}`,
  );
  deps.out(
    pc.dim('`{file}` in a run command is the test-file path placeholder.'),
  );
}

// --- feedback ----------------------------------------------------------------

interface FeedbackOptions {
  category: string;
  json?: boolean;
  open?: boolean;
}

export function feedbackCmd(
  message: string | undefined,
  opts: FeedbackOptions,
  deps: MainDeps,
): void {
  if (!(VALID_CATEGORIES as readonly string[]).includes(opts.category)) {
    deps.out(
      `${pc.bold(pc.red(CROSS))} Unknown --category '${text(opts.category)}'. Choose one of: ${text(VALID_CATEGORIES.join(', '))}.`,
    );
    throw new CliExitError(1);
  }
  if (!message || !message.trim()) {
    deps.out(
      `${pc.bold(pc.red(CROSS))} A feedback message is required.\nUsage: ${pc.bold('canary feedback "<message>" [--category bug|ux|docs|idea]')}`,
    );
    throw new CliExitError(1);
  }

  const fb = buildFeedback(message.trim(), opts.category, resolveVersion(deps));

  if (opts.json) {
    deps.out(jsonIndent2(fb));
    return;
  }

  deps.out(`${pc.bold(pc.green('Canary Feedback'))}\n`);
  deps.out(`${pc.bold('Category:')} ${text(fb.category)}`);
  deps.out(`${pc.bold('Message:')} ${text(fb.message)}`);
  deps.out(`\n${pc.bold('Attached context')} (no env vars, no file contents):`);
  for (const [k, v] of Object.entries(fb.context)) {
    deps.out(`  - ${text(k)}: ${text(v)}`);
  }
  deps.out(`\n${pc.bold('Open this pre-filled issue to submit:')}`);
  deps.out(fb.issue_url);

  if (opts.open) {
    deps.openBrowser(fb.issue_url);
    deps.out(
      `\n${pc.dim(`Opened in your browser ${EM_DASH} review and submit there.`)}`,
    );
  }
}

// --- run ---------------------------------------------------------------------

export function runCmd(
  filePath: string,
  framework: string,
  deps: MainDeps,
): void {
  deps.out(
    `\n${pc.bold(pc.cyan(`${ROCKET} Canary Executing ${text(framework)} Test...`))}\n`,
  );

  const [exitCode, stdout, stderr] = deps
    .makeExecutor()
    .execute(filePath, framework);

  const colorize = exitCode === 0 ? pc.green : pc.red;
  deps.out(
    colorize(
      `Result: ${exitCode === 0 ? 'Success' : 'Failure'} (Exit ${exitCode})`,
    ),
  );

  // #1040: the runner's stderr is a diagnostic, not output. Echoing it on
  // stdout made it impossible for a caller to separate the two.
  // #1966: verbatim, colours and lines kept, minus what can deceive a reader
  // (OSC links, cursor moves, bidi, a bare CR): see `runnerOutput`.
  if (stderr) deps.err(`\n${pc.red('Error:')}\n${runnerOutput(stderr)}`);
  if (stdout) deps.out(`\n${pc.dim('Output:')}\n${runnerOutput(stdout)}`);
  // #1007: a failed run must fail the process, so `canary run ... && deploy`
  // cannot read a red test as green. Normalized to 1 (not the runner's code).
  if (exitCode !== 0) throw new CliExitError(1);
}

// --- init / setup ------------------------------------------------------------

function companyJsonPresent(deps: MainDeps): boolean {
  return existsSync(join(deps.cwd(), '.canary', 'company.json'));
}

function printInitSignpost(deps: MainDeps): void {
  deps.out(
    `\n${pc.bold(pc.cyan('canary init'))} ${EM_DASH} what would you like to do?\n`,
  );
  if (!companyJsonPresent(deps)) {
    deps.out(
      `${pc.yellow(`This repo has no ${pc.bold('.canary/company.json')} yet ${EM_DASH} agents that rely on it run degraded.`)}\n`,
    );
  }
  deps.out(
    `${pc.bold('Set up canary in this repo')} (recommended first step):`,
  );
  deps.out(
    `  ${pc.bold(pc.green('canary setup'))}  ${pc.dim('alias for `canary company-knowledge init`')}\n`,
  );
  deps.out(pc.bold('Scaffold a test suite:'));
  deps.out(
    `  ${pc.bold(pc.green('canary init <framework>'))}  ${pc.dim('playwright | vitest | pytest | k6')}\n`,
  );
}

/** The fields of a scaffolder result that `initCmd` reports on. */
type ScaffoldResult = {
  status?: string;
  guidance?: string;
  created_dirs?: string[];
  created_files?: string[];
  skipped_files?: string[];
};

export function initCmd(framework: string | undefined, deps: MainDeps): void {
  if (framework === undefined) {
    printInitSignpost(deps);
    return;
  }

  deps.out(
    `\n${pc.bold(pc.cyan(`${HAMMER} Canary Initializing ${text(framework)} Scaffold...`))}\n`,
  );

  // Only scaffold() is guarded: its plain Error means an unknown framework. A
  // wider try also caught the CliExitError(2) thrown for `unsupported` below
  // and reported it as "Error: exit 2" plus the unknown-framework hint.
  let result: ScaffoldResult;
  try {
    result = deps.makeScaffolder().scaffold(framework) as ScaffoldResult;
  } catch (e) {
    // The scaffolder throws a plain Error for an unknown framework. #1007: that
    // is a usage error -- report it on stderr and exit 2, never exit 0.
    deps.err(
      `\n${pc.bold(pc.red(`${REDX} Error: ${text(e instanceof Error ? e.message : String(e))}`))}`,
    );
    deps.err(pc.yellow('Supported frameworks: playwright, vitest, pytest, k6'));
    throw new CliExitError(2);
  }

  if (result.status === 'unsupported') {
    // #1040: nothing was scaffolded, so exiting 0 told a script the opposite.
    // Exit 2 matches the unknown-framework case above -- both mean the
    // invocation has to change, not that the command half-worked.
    deps.err(pc.bold(pc.yellow(`${WARN} ${text(result.guidance)}`)));
    throw new CliExitError(2);
  }

  deps.out(`${pc.bold(pc.green(`${CHECK_MARK} Scaffolding Complete`))}\n`);

  if (result.created_dirs && result.created_dirs.length) {
    deps.out(pc.bold('Directories Created:'));
    for (const d of result.created_dirs) deps.out(`  + ${text(d)}`);
  }
  if (result.created_files && result.created_files.length) {
    deps.out(`\n${pc.bold('Files Created:')}`);
    for (const f of result.created_files) deps.out(`  + ${text(f)}`);
  }
  if (result.skipped_files && result.skipped_files.length) {
    deps.out(`\n${pc.bold(pc.yellow('Files Skipped (Already Exist):'))}`);
    for (const f of result.skipped_files) deps.out(`  - ${text(f)}`);
  }

  deps.out(`\n${pc.bold(pc.cyan(`${NEXT} Next Steps:`))}`);
  const fw = framework.toLowerCase();
  if (fw === 'playwright') {
    deps.out(
      `  1. Run: ${pc.bold(pc.green('npm install -D @playwright/test'))}`,
    );
    deps.out(`  2. Run: ${pc.bold(pc.green('npx playwright install'))}`);
  } else if (fw === 'vitest') {
    deps.out(`  1. Run: ${pc.bold(pc.green('npm install -D vitest'))}`);
  } else if (fw === 'pytest') {
    deps.out(`  1. Run: ${pc.bold(pc.green('pip install pytest'))}`);
  } else if (fw === 'k6') {
    deps.out(
      `  1. Install k6: ${pc.bold(pc.green('https://k6.io/docs/getting-started/installation/'))}`,
    );
  }
}

interface SetupOptions {
  force?: boolean;
}

export function setupCmd(opts: SetupOptions, deps: MainDeps): void {
  ckInitCmd({ force: opts.force ?? false }, deps);
}

// --- migrate -----------------------------------------------------------------

interface MigrateOptions {
  path: string;
  framework?: string;
  from?: string;
  overlay?: string;
  apply?: boolean;
  check?: boolean;
  force?: boolean;
  json?: boolean;
  adoptionReport?: boolean;
}

function resolveMigrateOverlay(
  fromOverlay: string | undefined,
  overlay: string | undefined,
  deps: MainDeps,
): string | null {
  if (fromOverlay) {
    if (overlay) {
      deps.out(
        pc.yellow(
          'Both --from and --overlay given; using --from and ignoring --overlay.',
        ),
      );
    }
    try {
      return resolveOverlay(fromOverlay, deps.home());
    } catch (e) {
      if (e instanceof OverlayNotFound) {
        // #1040: a failure report belongs on stderr.
        deps.err(`\n${pc.bold(pc.red(CROSS))} ${text(e.message)}`);
        throw new CliExitError(1);
      }
      throw e;
    }
  }

  if (overlay) {
    deps.out(
      pc.yellow(
        `--overlay is deprecated; use ${pc.bold('--from <overlay-name|path>')} instead.`,
      ),
    );
    return resolve(overlay);
  }

  const tracked = listOverlays(deps.home());
  if (tracked.length === 1) {
    deps.out(
      pc.dim(
        `Using tracked overlay '${text(tracked[0])}' (the only one registered).`,
      ),
    );
    return resolveOverlay(tracked[0]!, deps.home());
  }
  if (tracked.length > 1) {
    deps.err(
      `\n${pc.bold(pc.red(CROSS))} ${tracked.length} tracked overlays registered (${text(tracked.join(', '))}).\nChoose one with ${pc.bold('--from <name>')}.`,
    );
    throw new CliExitError(1);
  }
  return null;
}

/**
 * `--adoption-report`: which adoption pieces are in place here (#459).
 *
 * Read-only, and unlike `--check` it runs WITHOUT an overlay: "no overlay is
 * tracked" is itself one of the answers a half-adopted repo needs, so refusing
 * to report until one exists would hide the most common gap.
 */
function migrateAdoption(
  migrator: ReturnType<MainDeps['makeMigrator']>,
  root: string,
  overlayPath: string | null,
  json: boolean,
  deps: MainDeps,
): void {
  let report;
  try {
    report = gatherAdoptionReport(migrator, root, overlayPath, deps.home());
  } catch (e) {
    deps.err(`\n${pc.bold(pc.red(CROSS))} ${text(errMessage(e))}`);
    throw new CliExitError(migrateErrorExit(e));
  }
  deps.out(json ? jsonIndent2(report.to_dict()) : block(report.to_markdown()));
  throw new CliExitError(report.exit_code());
}

function migrateCheck(
  migrator: ReturnType<MainDeps['makeMigrator']>,
  root: string,
  overlayPath: string | null,
  framework: string | null,
  json: boolean,
  deps: MainDeps,
): void {
  if (overlayPath === null) {
    // #1065: no overlay means no comparison basis, so zero skills were
    // checked -- a strictly larger abstention than the zero-denominator run
    // `FreshnessReport.exit_code()` already reports as 3. Exiting 0 here made
    // `canary migrate --check && ...` proceed as though freshness had been
    // verified. ADR 0009 reserves 3 for this and names `migrate --check` a gate.
    //
    // The notice goes to stderr because it is now a diagnostic rather than
    // the report a `--json` caller parses off stdout (#1040's rule). PR #1063
    // kept this line on stdout on the strength of its exit 0; that is the
    // premise this changes.
    deps.err(
      `\n${pc.yellow('No overlay to check against.')} Track one with ${pc.bold('canary overlay add')} or pass ${pc.bold('--from <overlay>')}.`,
    );
    throw new CliExitError(EXIT_ABSTAINED);
  }

  let report;
  try {
    // #1353: forward --framework so the gate examines the shape set an
    // overridden `--apply` deployed to -- a scaffold-less framework (locust)
    // leaves nothing detection can find, so dropping it checks zero skills.
    report = migrator.checkFreshness(root, { overlayPath, framework });
  } catch (e) {
    deps.err(`\n${pc.bold(pc.red(CROSS))} ${text(errMessage(e))}`);
    throw new CliExitError(migrateErrorExit(e));
  }

  if (json) {
    deps.out(jsonIndent2(report.to_dict()));
  } else {
    deps.out(block(report.to_markdown(MARKDOWN_VIEW)));
  }

  throw new CliExitError(report.exit_code());
}

/**
 * Dispatch the report-only modes, which each exit via `CliExitError`.
 *
 * One gate for both so `migrateCmd` carries a single "does this run write?"
 * branch: a second report mode added inline is how the writing path acquires an
 * accidental fall-through.
 */
function migrateReportOnly(
  opts: MigrateOptions,
  migrator: ReturnType<MainDeps['makeMigrator']>,
  root: string,
  overlayPath: string | null,
  deps: MainDeps,
): void {
  const json = opts.json ?? false;
  if (opts.adoptionReport) {
    migrateAdoption(migrator, root, overlayPath, json, deps);
  }
  if (opts.check) {
    migrateCheck(
      migrator,
      root,
      overlayPath,
      opts.framework || null,
      json,
      deps,
    );
  }
}

/**
 * #1416: reject an unknown `--framework` before any mode runs or writes --
 * falling back to detection answered a question the user did not ask. Exit 1,
 * as for an unknown `--from`: on `--check`, 2 already means "local edits".
 */
function rejectUnknownFramework(
  framework: string | undefined,
  migrator: ReturnType<MainDeps['makeMigrator']>,
  deps: MainDeps,
): void {
  const unknown = framework
    ? migrator.unknownFrameworkMessage(framework)
    : null;
  if (unknown === null) return;
  deps.err(`\n${pc.bold(pc.red(CROSS))} ${text(unknown)}`);
  throw new CliExitError(1);
}

export function migrateCmd(rawOpts: MigrateOptions, deps: MainDeps): void {
  const migrator = deps.makeMigrator();
  rejectUnknownFramework(rawOpts.framework, migrator, deps);
  // Case-insensitive, as the scaffolder always was: every mode sees one key.
  const opts: MigrateOptions =
    rawOpts.framework === undefined
      ? rawOpts
      : { ...rawOpts, framework: rawOpts.framework.toLowerCase() };
  const root = resolve(opts.path);
  const overlayPath = resolveMigrateOverlay(opts.from, opts.overlay, deps);

  // Both report-only modes exit here; neither ever reaches the writing path.
  migrateReportOnly(opts, migrator, root, overlayPath, deps);
  requireHarnessProject(migrator, root, deps);

  const dryRun = !opts.apply;
  deps.out(
    `\n${pc.bold(pc.cyan('Canary Migrate'))} ${dryRun ? pc.dim('(dry run)') : pc.green('(apply)')}\n`,
  );

  if (!dryRun) deps.out(`${pc.yellow('Writing files to disk...')}\n`);

  let report;
  try {
    report = migrator.migrate(root, {
      dryRun,
      framework: opts.framework || null,
      overlayPath,
      force: opts.force ?? false,
    });
  } catch (e) {
    deps.err(`\n${pc.bold(pc.red('Error:'))} ${text(errMessage(e))}`);
    throw new CliExitError(migrateErrorExit(e));
  }

  emitMigrateReport(report, opts.json ?? false, dryRun, deps);
}

/** An error's raw message: wrap it in `text`, it can quote file bytes (#1966). */
function errMessage(e: unknown): unknown {
  return e instanceof Error ? e.message : e;
}

/** Exit 1 unless `root` is a harness project migrate can work on. */
function requireHarnessProject(
  migrator: ReturnType<MainDeps['makeMigrator']>,
  root: string,
  deps: MainDeps,
): void {
  let ctx;
  try {
    ctx = migrator.detect(root);
  } catch (e) {
    deps.err(`\n${pc.bold(pc.red('Detection error:'))} ${text(errMessage(e))}`);
    throw new CliExitError(1);
  }
  if (ctx.is_harness_project) return;
  deps.err(
    ctx.not_test_project_reason
      ? `\n${pc.bold(pc.red(CROSS))} ${text(ctx.not_test_project_reason)}`
      : `\n${pc.bold(pc.red(CROSS))} No harness project detected at ${pc.bold(text(root))}.\nExpected ${pc.dim('harness.config.json')} and ${pc.dim('.harness/')} directory.`,
  );
  throw new CliExitError(1);
}

/**
 * Print the migrate report in the caller's mode, then exit with its verdict:
 * 3 when an apply from an overlay deployed zero skills (#1207), else 0.
 */
function emitMigrateReport(
  report: ReturnType<ReturnType<MainDeps['makeMigrator']>['migrate']>,
  json: boolean,
  dryRun: boolean,
  deps: MainDeps,
): void {
  if (json) {
    deps.out(
      jsonIndent2({
        framework: report.framework,
        shape: report.shape,
        dry_run: report.dry_run,
        created_files: report.created_files,
        created_dirs: report.created_dirs,
        skipped_configs: report.skipped_configs,
        preserved_files: report.preserved_files,
        would_create: report.would_create,
        manual_followups: report.manual_followups,
        config_warnings: report.config_warnings,
        deployed_skills: report.deployed_skills.map((r) => ({
          skill_name: r.skill_name,
          status: r.status,
          note: r.note,
        })),
        installed_workflows: report.installed_workflows.map((r) => r.to_dict()),
        // #504 part 1 (spec test 28), additive: every key above keeps its name
        // and value. `existing_suites` closes a #585 gap -- it was on the
        // report but never in JSON, leaving a scripted consumer with
        // `would_create: []` and no reason attached. `workspace` is `null`
        // for a single-package repo; `shapes` is the set deployment used.
        existing_suites: report.existing_suites,
        workspace: report.workspace,
        shapes: report.shapes,
        // #1207, additive: an --apply from an overlay that deployed zero
        // skills is an abstention (exit 3), same denominator as --check.
        abstained: report.abstained,
      }),
    );
  } else {
    deps.out(block(report.to_markdown(MARKDOWN_VIEW)));
    if (dryRun && report.would_create.length) {
      deps.out(
        `\n${pc.dim(`Re-run with ${pc.bold('--apply')} to write these files.`)}`,
      );
    }
  }
  const code = report.exit_code();
  if (code !== 0) throw new CliExitError(code);
}

// --- review-test / flake-check -----------------------------------------------

interface LintOptions {
  static?: boolean;
  framework?: string;
  json?: boolean;
}

const SEV_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2 };

function findingPayload(f: LintFinding): Record<string, unknown> {
  return {
    file: f.file,
    line: f.line,
    rule: f.rule,
    severity: f.severity,
    message: f.message,
    suggestion: f.suggestion,
  };
}

/** Emit the abstention notice in the caller's output mode, then exit 3. */
function abstain(
  remedy: string,
  deps: MainDeps,
  json: boolean,
  skipped: SkipEntry[] = [],
  jsonPayload: unknown = [],
): never {
  const result: GateResult<never> = { checked: 0, findings: [] };
  // Only attach a non-empty list: `skippedSuffix` renders nothing for an empty
  // one, but leaving the key set would put `"skipped": []` in the shape other
  // producers use to mean "nothing was dropped".
  if (skipped.length > 0) result.skipped = skipped;
  const outcome = gateOutcome(result, 'gate');
  if (json) {
    deps.out(jsonIndent2(jsonPayload));
    deps.err(`${text(outcome.summaryLine)} ${text(remedy)}`);
  } else {
    deps.out(pc.bold(pc.yellow(text(outcome.summaryLine))));
    deps.out(`  ${text(remedy)}`);
  }
  throw new CliExitError(outcome.exitCode);
}

/**
 * The denominator guard shared by the file-scanning gates (#508 Wave 4a).
 *
 * `review-test` and `flake-check` used to render a green all-clear whenever
 * their finding list was empty -- indistinguishable from a run that scanned a
 * directory matching zero test files. That is the #503 shape: a gate that
 * verified nothing reporting a pass. Both are GATES (they carry an exit-code
 * contract), so a collapsed denominator exits 3.
 *
 * Returns without throwing when at least one file was collected; the caller's
 * normal rendering continues. `--json` keeps a parseable array on stdout -- only
 * the exit code and the stderr notice carry the abstention.
 */
function abstainOnZeroFiles(
  files: readonly string[],
  path: string,
  deps: MainDeps,
  json: boolean,
  jsonPayload: unknown = [],
): void {
  if (files.length > 0) return;
  abstain(
    `No test file matched under ${path} (looked for ${SCANNABLE_DESC}). ` +
      `Point at a directory that holds tests, or pass a single file directly.`,
    deps,
    json,
    [],
    jsonPayload,
  );
}

/**
 * The single-file half of the same guard (#566).
 *
 * `abstainOnZeroFiles` only ever fires on a directory: a single file is passed
 * straight through as a one-element list, so its denominator is never zero. It
 * can still be unmeasurable -- an extension no ruleset parses used to fall back
 * to the Python scanners, which find nothing in ESM JavaScript and so rendered
 * "No issues found" over a file that was never actually read. Zero findings
 * from a scanner that could not parse the input is an abstention, not a pass.
 */
function abstainOnUnlintableFile(
  path: string,
  deps: MainDeps,
  json: boolean,
  jsonPayload: unknown = [],
): void {
  if (frameworkForPath(path) !== null) return;
  const ext = extname(path) || basename(path);
  abstain(
    `Cannot lint ${ext} — no ruleset parses it, so a clean result would be ` +
      `meaningless (looked for ${SCANNABLE_DESC}).`,
    deps,
    json,
    [],
    jsonPayload,
  );
}

/**
 * The files the lint gates read. `fixtures/` below the scanned path is test
 * data, often planted defects (#2096), so it is left out and counted aloud. A
 * fixtures folder named as the path itself is still linted.
 */
function lintTargets(path: string, deps: MainDeps): string[] {
  if (!isDir(path)) return [path];
  const all = collectTestFiles(path);
  const files = all.filter(
    (f) =>
      !relative(path, f)
        .split(sep)
        .slice(0, -1)
        .some((part) => part === 'fixtures' || part === '__fixtures__'),
  );
  const left = all.length - files.length;
  if (left > 0)
    deps.err(
      `${left} file(s) under fixtures/ not linted. Name one to lint it.`,
    );
  return files;
}

/** What a lint sweep actually managed to read, and what it could not (#704). */
interface LintSweep {
  findings: LintFinding[];
  /** Files the scanner genuinely opened. Unreadable files do NOT count. */
  checked: number;
  skipped: SkipEntry[];
}

/**
 * Run every collected file through `scan`, turning an unreadable one into a
 * skip instead of an escaped exception (#704).
 *
 * The third zero these commands can hit. `abstainOnZeroFiles` guards the
 * COLLECTOR and `abstainOnUnlintableFile` guards the RULESET; neither sees a
 * path that collects fine and then cannot be opened, so `readFileSync` threw
 * straight out of the handler and the CLI printed a raw Node stack. Not false
 * green -- it exited 1 -- but exit 1 means "I found findings", and a run that
 * opened nothing found nothing because it looked at nothing. Same shape
 * `scanVacuity` and `promotionVerdict` already use: catch an errno-coded error,
 * report a zero denominator plus a skip entry naming the cause.
 *
 * A fault with no errno code still throws. Swallowing an unknown one is how a
 * scanner learns to go quiet.
 */
function sweepFiles(
  files: readonly string[],
  scan: (file: string) => LintFinding[],
): LintSweep {
  const sweep: LintSweep = { findings: [], checked: 0, skipped: [] };
  for (const f of files) {
    try {
      sweep.findings.push(...scan(f));
      sweep.checked += 1;
    } catch (e) {
      const code = errnoCode(e);
      if (code === null) throw e;
      sweep.skipped.push({ name: f, reason: `could not be read (${code})` });
    }
  }
  return sweep;
}

/** Every collected file was unreadable: nothing was inspected, so exit 3. */
function abstainOnUnreadable(
  sweep: LintSweep,
  path: string,
  deps: MainDeps,
  json: boolean,
  jsonPayload: unknown = [],
): void {
  if (sweep.checked > 0) return;
  abstain(
    `Nothing under ${path} could be opened, so this is an absent result and ` +
      `not a clean one. Check the path exists and is readable.`,
    deps,
    json,
    sweep.skipped,
    jsonPayload,
  );
}

/** "(N file(s) checked)": the denominator a clean tick states (#1748). */
/**
 * D7 for the partial read: a file dropped from a run that still had a
 * denominator stays visible, or "clean" silently covers less than it claims.
 * In `--json` the notice rides stderr so stdout stays a parseable array.
 */
function reportSkips(sweep: LintSweep, deps: MainDeps, json: boolean): void {
  if (sweep.skipped.length === 0) return;
  const line = `${WARN} Not every collected file was read${skippedSuffix(sweep.skipped)}`;
  if (json) deps.err(text(line));
  else deps.out(pc.yellow(text(line)));
}

export function reviewTestCmd(
  path: string,
  opts: LintOptions,
  deps: MainDeps,
): void {
  const json = opts.json === true;
  const files = lintTargets(path, deps);
  // #1748: the --json document is `{files, checked, findings}`, never a bare
  // array -- `[]` was the same bytes for "clean" and "read nothing".
  const empty = { files: files.length, checked: 0, findings: [] };
  abstainOnZeroFiles(files, path, deps, json, empty);
  if (!isDir(path) && !opts.framework)
    abstainOnUnlintableFile(path, deps, json, empty);
  const linter = deps.makeLinter();
  const sweep = sweepFiles(files, (f) => linter.lint(f, opts.framework));
  abstainOnUnreadable(sweep, path, deps, json, empty);
  reportSkips(sweep, deps, json);
  const allFindings = sweep.findings;

  // `--json` renders the machine payload and then falls through to the same
  // exit-code decision as human mode. It used to `return` here, so a consumer
  // gating on `$?` saw every finding-bearing run as clean (#566).
  if (json) {
    deps.out(
      jsonIndent2({
        files: files.length,
        checked: sweep.checked,
        findings: allFindings.map(findingPayload),
      }),
    );
    if (allFindings.some((f) => f.severity === 'critical')) {
      throw new CliExitError(1);
    }
    return;
  }

  if (allFindings.length === 0) {
    deps.out(
      pc.bold(
        pc.green(
          `${CHECK_MARK} No issues found (${sweep.checked} file(s) checked).`,
        ),
      ),
    );
    return;
  }

  allFindings.sort(
    (a, b) =>
      cmpStr(a.file, b.file) ||
      a.line - b.line ||
      (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9),
  );

  const counts: Record<string, number> = { critical: 0, warning: 0, info: 0 };
  for (const f of allFindings) {
    counts[f.severity] = (counts[f.severity] ?? 0) + 1;
    const tag = `[${f.severity.toUpperCase()}]`;
    deps.out(
      `${f.severity === 'critical' ? pc.red(text(tag)) : f.severity === 'warning' ? pc.yellow(text(tag)) : pc.dim(text(tag))} ${text(f.file)}:${f.line} ${pc.dim(`(${text(f.rule)})`)}`,
    );
    deps.out(`  ${text(f.message)}`);
    deps.out(`  ${pc.dim(`${ARROW} ${text(f.suggestion)}`)}\n`);
  }

  // Each count inline as a pc.* call, so the #1966 guard can see them.
  const { critical: c = 0, warning: w = 0, info: i = 0 } = counts;
  deps.out(
    `${pc.bold(`${allFindings.length} finding(s):`)} ` +
      `${c ? pc.red(`${c} critical`) : ''}${c && (w || i) ? ', ' : ''}` +
      `${w ? pc.yellow(`${w} warning`) : ''}${w && i ? ', ' : ''}` +
      `${i ? pc.dim(`${i} info`) : ''}`,
  );

  if (counts['critical']) throw new CliExitError(1);
}

export function flakeCheckCmd(
  path: string,
  opts: { json?: boolean },
  deps: MainDeps,
): void {
  const json = opts.json === true;
  const files = lintTargets(path, deps);
  abstainOnZeroFiles(files, path, deps, json);
  if (!isDir(path)) abstainOnUnlintableFile(path, deps, json);
  const linter = deps.makeLinter();
  const sweep = sweepFiles(files, (f) => linter.flakeCheck(f));
  abstainOnUnreadable(sweep, path, deps, json);
  reportSkips(sweep, deps, json);
  const allFindings = sweep.findings;

  // Exit-code parity with human mode, same reason as `review-test` above.
  if (json) {
    deps.out(jsonIndent2(allFindings.map(findingPayload)));
    if (allFindings.length > 0) throw new CliExitError(1);
    return;
  }

  if (allFindings.length === 0) {
    deps.out(
      pc.bold(
        pc.green(
          `${CHECK_MARK} No flakiness patterns detected (${sweep.checked} file(s) checked).`,
        ),
      ),
    );
    return;
  }

  for (const f of allFindings) {
    const tag = `[${f.severity.toUpperCase()}]`;
    deps.out(
      `${f.severity === 'critical' ? pc.red(text(tag)) : pc.yellow(text(tag))} ${text(f.file)}:${f.line} ${pc.dim(`(${text(f.rule)})`)}`,
    );
    deps.out(`  ${text(f.message)}`);
    deps.out(`  ${pc.dim(`${ARROW} ${text(f.suggestion)}`)}\n`);
  }

  deps.out(pc.bold(`${allFindings.length} flakiness pattern(s) found.`));
  throw new CliExitError(1);
}

// --- vacuity-check (canary-cassandra, #612) ----------------------------------

const VACUITY_NOTICE =
  'Note: `canary check --only vacuity` runs this same scan and can fail a PR on new findings only. This command still works.';

/** The exit-code table `canary vacuity-check --help` prints (#1322). */
export const VACUITY_EXIT_HELP = scanBaseline.BASELINE_EXIT_HELP;

/**
 * `--baseline` / `--update-baseline` for vacuity-check (#1322): the shared
 * ratchet, keyed on the test NAME so the identity survives line drift. Null
 * when neither flag was given; a bad flag or baseline file exits 2 here.
 */
function vacuityBaseline(
  opts: scanBaseline.BaselineOpts,
  checked: number,
  findings: VacuityFinding[],
  deps: MainDeps,
): scanBaseline.BaselineRun | null {
  const ids = findings.map((f) => ({
    file: f.file,
    rule: f.rule,
    anchor: f.test,
  }));
  const usage = scanBaseline.baselineFlagError(opts);
  const run = usage
    ? null
    : scanBaseline.runBaseline('canary vacuity-check', opts, checked, ids);
  const error = usage ?? run?.error;
  if (error) {
    deps.err(`canary vacuity-check: ${text(error)}`);
    throw new CliExitError(2);
  }
  return run;
}

/**
 * The CLI surface of the vacuity scanner.
 *
 * Registered as an **advisory** command, not a gate: this repo's established
 * shape for a brand-new detector is advisory first, ratchet to strict only after
 * triage (the dogfooding jobs, #485). So findings exit 0.
 *
 * The abstention half is NOT advisory, and the asymmetry is the whole #508
 * doctrine. "I found weak tests" is information a repo absorbs over time; "I
 * verified nothing" is a broken instrument, and a vacuity detector that reported
 * its own silence as success would be the exact false-green class it exists to
 * find. Two distinct zeros are guarded: no file matched, and files matched but
 * held no tests -- a scanner that only checked the first prints a clean tick on
 * the second.
 *
 * Both denominators (files resolved, tests scanned) render on EVERY verdict,
 * not only on an abstention (#1084): a reader who cannot see how many files the
 * path resolved cannot tell a genuinely clean sweep from a stale glob.
 */
export function vacuityCheckCmd(
  path: string,
  opts: { json?: boolean; verbose?: boolean } & scanBaseline.BaselineOpts,
  deps: MainDeps,
): void {
  // stderr, so `--json` on stdout still parses.
  deps.err(VACUITY_NOTICE);
  const json = opts.json === true;
  const verbose = opts.verbose === true;
  const nested: string[] = [];
  const files = isDir(path)
    ? collectTestFiles(path, (dir) => nested.push(dir))
    : [path];

  const findings: VacuityFinding[] = [];
  const skipped: SkipEntry[] = [];
  let checked = 0;
  for (const f of files) {
    const r = scanVacuity(f);
    checked += r.checked;
    findings.push(...r.findings);
    if (r.skipped) skipped.push(...r.skipped);
  }
  if (files.length === 0) {
    skipped.push({
      name: path,
      reason: `no test file matched (looked for ${SCANNABLE_DESC})`,
    });
  }

  // #860: the summary line carries one entry per skip REASON with its count,
  // not one per test -- 232 titles on one line is how skips get ignored. The
  // per-test list stays reachable (--verbose, --json), so every skip remains
  // countable and locatable; only the summary line is compacted.
  const byReason = new Map<string, number>();
  for (const s of skipped)
    byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1);
  // The suffix is built here rather than by `skippedSuffix`, whose count is the
  // number of ENTRIES -- fed per-reason groups it would report "1 skipped" for
  // 13 skipped tests.
  const groups = [...byReason]
    .map(([reason, n]) => `${n} test(s) [${reason}]`)
    .join('; ');
  // #1084: `checked` counts TESTS, so it cannot distinguish "the glob resolved
  // nothing" from "the files it resolved held no runnable test" -- both print
  // zero. Both denominators therefore travel on every verdict, pass or
  // abstention: a collapsed one has to be locatable, not merely loud.
  const denominator = `[${files.length} file(s) resolved, ${checked} test(s) scanned]`;
  const outcome = vacuityOutcome(
    { checked, findings, skipped },
    ` ${denominator}` +
      (skipped.length === 0 ? '' : ` (${skipped.length} skipped: ${groups})`),
  );
  const { summaryLine } = outcome;
  // `advisory` keeps findings at exit 0; the abstention still has to be loud, so
  // the exit code for a zero denominator is taken from the gate contract. A
  // baseline run owns the exit code instead (0 / 1 new / 3 abstained).
  const bl = vacuityBaseline(opts, checked, findings, deps);
  const exitCode = bl?.exitCode ?? (outcome.abstained ? EXIT_ABSTAINED : 0);

  if (json) {
    deps.out(
      jsonIndent2({
        files: files.length,
        checked,
        abstained: outcome.abstained,
        findings,
        skipped,
        skipped_nested_repos: nested,
        ...(bl && { baseline: scanBaseline.baselineJson(bl) }),
      }),
    );
    if (exitCode !== 0) throw new CliExitError(exitCode);
    return;
  }

  for (const f of findings) {
    const tag = `[${f.severity.toUpperCase()}]`;
    deps.out(
      `${f.severity === 'critical' ? pc.red(text(tag)) : pc.yellow(text(tag))} ${text(f.file)}:${f.line} ${pc.dim(`(${text(f.rule)})`)}` +
        (f.fidelity ? pc.dim(` [${text(f.fidelity)}]`) : ''),
    );
    deps.out(`  ${text(f.test)}: ${text(f.message)}`);
    deps.out(`  ${pc.dim(`${ARROW} ${text(f.suggestion)}`)}\n`);
  }
  if (verbose && skipped.length > 0) {
    deps.out(pc.bold('Skipped:'));
    for (const s of skipped)
      deps.out(`  ${text(s.name)} ${pc.dim(`[${text(s.reason)}]`)}`);
  }
  deps.out(
    (outcome.abstained
      ? pc.bold(pc.yellow(text(summaryLine)))
      : pc.bold(text(summaryLine))) +
      (skipped.length > 0 && !verbose
        ? ` ${pc.dim('(--verbose to list skipped tests)')}`
        : ''),
  );
  // #1960: the NEW/FIXED lines echo flagged source; like the skills twin
  // (#1959) each line shows its hidden bytes (`\x1b`). Output only: the
  // baseline keys keep the raw anchor.
  if (bl) {
    deps.out(block(scanBaseline.renderBaselineText(shownBaseline(bl))));
  }
  if (exitCode !== 0) throw new CliExitError(exitCode);
}

/**
 * The run with each listed field shown on one line (#2015): `visible` turns a
 * newline into `\x0a`. A stored baseline's anchor, file or rule may hold one,
 * which split its FIXED line and let the rest pass for a line of canary's own;
 * the per-line `visible` above only saw each half. Output only, as above.
 */
function shownBaseline(bl: scanBaseline.BaselineRun): scanBaseline.BaselineRun {
  const esc = (v: string): string => visible(v, { quote: false });
  const entry = <E extends { file: string; rule: string; anchor: string }>(
    e: E,
  ): E => ({
    ...e,
    file: esc(e.file),
    rule: esc(e.rule),
    anchor: esc(e.anchor),
  });
  const { cmp, shown, error } = bl;
  return {
    ...bl,
    file: esc(bl.file),
    ...(error !== undefined && { error: esc(error) }),
    ...(cmp && {
      cmp: { ...cmp, new: cmp.new.map(entry), fixed: cmp.fixed.map(entry) },
    }),
    ...(shown && {
      shown: new Map([...shown].map(([k, v]) => [esc(k), esc(v)])),
    }),
  };
}

// --- promote-check (#477) ----------------------------------------------------

/**
 * The gate `canary-promote-test` Phase 1 consumes.
 *
 * Unlike `vacuity-check` this IS a gate, and deliberately so: it does not scan a
 * repository, it decides whether ONE generated draft may enter the committed
 * suite. A blocking finding there is not a backlog item to triage, it is a
 * reason not to import the draft. Nothing existing turns red -- the command is
 * new and only ever pointed at `tests/generated/`.
 */
export function promoteCheckCmd(
  path: string,
  opts: { json?: boolean },
  deps: MainDeps,
): void {
  const verdict = promotionVerdict(path);
  if (opts.json === true) {
    deps.out(jsonIndent2(verdict as unknown as Record<string, unknown>));
    if (verdict.exitCode !== 0) throw new CliExitError(verdict.exitCode);
    return;
  }

  for (const axis of verdict.axes) {
    for (const f of axis.findings) {
      const blocking = axis.gating && verdict.blocked.includes(f.rule);
      deps.out(
        `${blocking ? pc.red('[BLOCK]') : pc.yellow('[ADVISORY]')} ${text(verdict.file)}:${f.line} ${pc.dim(`(${text(f.rule)}/${text(axis.axis)})`)}` +
          (f.fidelity ? pc.dim(` [${text(f.fidelity)}]`) : ''),
      );
      deps.out(`  ${text(f.message)}`);
      deps.out(`  ${pc.dim(`${ARROW} ${text(f.suggestion)}`)}\n`);
    }
  }

  // No glyph on `abstain`: `gateOutcome` already opens its summary line with the
  // warning sign, and two in a row read as a rendering bug rather than emphasis.
  const d = verdict.decision;
  deps.out(
    `${pc.bold(d === 'promote' ? pc.green(`${CHECK_MARK} PROMOTE`) : d === 'block' ? pc.red(`${REDX} BLOCK`) : pc.yellow('ABSTAIN'))} ${EM_DASH} ${text(verdict.summaryLine)}`,
  );
  if (verdict.remedy) deps.out(`  ${text(verdict.remedy)}`);
  if (verdict.exitCode !== 0) throw new CliExitError(verdict.exitCode);
}

// --- heal-test ---------------------------------------------------------------

interface HealOptions {
  pattern?: boolean;
  dryRun?: boolean;
  json?: boolean;
}

export function healTestCmd(
  path: string,
  opts: HealOptions,
  deps: MainDeps,
): void {
  if (!isFile(path)) {
    // #1040: an error report belongs on stderr.
    deps.err(pc.red(`Error: ${text(path)} is not a file.`));
    throw new CliExitError(1);
  }

  const result = deps.makeHealer().heal(path);

  if (opts.json) {
    const payload = {
      file: result.file,
      changed: result.changed,
      changes: result.changes.map((c) => ({
        line: c.line,
        rule: c.rule,
        description: c.description,
        before: c.before.trim(),
        after: c.after.trim(),
      })),
      skipped: result.skipped,
    };
    deps.out(jsonIndent2(payload));
    if (result.changed && !opts.dryRun) {
      writeFileSync(path, result.patched_content, 'utf-8');
    }
    return;
  }

  if (!result.changed) {
    // #1743: a wait the healer left in place is not a clean file.
    if (!result.unhealed) {
      deps.out(
        pc.bold(pc.green(`${CHECK_MARK} No auto-fixable patterns found.`)),
      );
    }
    for (const s of result.skipped) {
      deps.out(`${pc.yellow(`${WARN} Skipped:`)} ${text(s)}`);
    }
    return;
  }

  deps.out(
    `${pc.bold(pc.cyan(`${WRENCH} Pattern fixes for ${text(path)}`))}\n`,
  );
  for (const c of result.changes) {
    deps.out(
      `${pc.green(`line ${c.line}`)} ${pc.dim(`(${text(c.rule)})`)} ${text(c.description)}`,
    );
    // Raw source lines from the test file (#1966): spacing kept, and a
    // hidden character (a Trojan Source bidi override) shown, not run.
    deps.out(
      `  ${pc.red(`- ${block(visible(c.before.trim(), { quote: false }))}`)}`,
    );
    deps.out(
      `  ${pc.green(`+ ${block(visible(c.after.trim(), { quote: false }))}`)}\n`,
    );
  }

  for (const s of result.skipped) {
    deps.out(`${pc.yellow(`${WARN} Skipped:`)} ${text(s)}\n`);
  }

  if (opts.dryRun) {
    deps.out(
      pc.dim(
        `${result.changes.length} fix(es) ready. Re-run without --dry-run to apply.`,
      ),
    );
  } else {
    writeFileSync(path, result.patched_content, 'utf-8');
    deps.out(
      pc.bold(
        pc.green(
          `${CHECK_MARK} ${result.changes.length} fix(es) applied to ${text(path)}`,
        ),
      ),
    );
  }
}

// --- version / upgrade -------------------------------------------------------

export function versionCmd(deps: MainDeps): void {
  deps.out(renderBanner(resolveVersion(deps)));
}

interface UpgradeOptions {
  dryRun?: boolean;
}

export function upgradeCmd(opts: UpgradeOptions, deps: MainDeps): void {
  const current = resolveVersion(deps);
  deps.out(pc.dim(`Current version: ${text(current)}`));

  if (opts.dryRun) {
    deps.out(
      pc.dim(`Dry run ${EM_DASH} run without --dry-run to apply the upgrade.`),
    );
    return;
  }

  const res = deps.runSubprocess('npm', [
    'install',
    '-g',
    `${NPM_PACKAGE}@latest`,
  ]);

  // `status === null` is the ONLY signal that the binary is missing — main-deps
  // maps a spawn error to null (see SubprocessResult). Any number means npm ran,
  // so npm's own stderr is the real diagnosis and must not be swallowed.
  if (res.status === null) {
    deps.err(
      `${pc.red('Upgrade failed.')} npm was not found on PATH.\n` +
        `Canary ships on npm ${EM_DASH} install Node.js, then run:  ` +
        pc.bold(`npm install -g ${NPM_PACKAGE}@latest`),
    );
    throw new CliExitError(1);
  }

  if (res.status !== 0) {
    const detail =
      res.stderr.trim() || res.stdout.trim() || `npm exited ${res.status}.`;
    deps.err(`${pc.red('Upgrade failed.')}\n${runnerOutput(detail)}`);
    throw new CliExitError(1);
  }

  // This process holds the version it booted with, so it cannot observe the
  // version npm just installed. Report what is actually known rather than a
  // comparison that would always claim "already up to date".
  deps.out(
    pc.green(
      `${CHECK} Upgraded ${NPM_PACKAGE}. Run \`canary --version\` to confirm.`,
    ),
  );
}

// --- overlay / doctor / uninstall / testtracker (npm-shim pointers) ----------

export function overlayCmd(deps: MainDeps): void {
  deps.out(
    `${pc.yellow('`canary overlay` is provided by the npm install of Canary.')}\nInstall it with:  ${pc.bold('npm install -g canary-test-cli')}\nThe pipx/Python entry point does not include the overlay commands.`,
  );
  throw new CliExitError(1);
}

export function doctorCmd(deps: MainDeps): void {
  deps.out(
    `${pc.yellow('`canary doctor` is provided by the npm install of Canary.')}\nInstall it with:  ${pc.bold('npm install -g canary-test-cli')}\nThe pipx/Python entry point does not include the doctor command.`,
  );
  throw new CliExitError(1);
}

export function uninstallCmd(deps: MainDeps): void {
  deps.out(
    `${pc.yellow('`canary uninstall` is provided by the npm install of Canary.')}\nInstall it with:  ${pc.bold('npm install -g canary-test-cli')}\nThe pipx/Python entry point does not include the uninstall command.`,
  );
  throw new CliExitError(1);
}

export function testtrackerCmd(deps: MainDeps): void {
  deps.out(
    `${pc.yellow('`canary testtracker` is provided by the npm install of Canary.')}\nInstall it with:  ${pc.bold('npm install -g canary-test-cli')}\nThe pipx/Python entry point does not include the testtracker command.`,
  );
  throw new CliExitError(1);
}

// --- ticket-update -----------------------------------------------------------

interface TicketUpdateOptions {
  testFile?: string;
  result?: string;
  dryRun?: boolean;
  commentOnly?: boolean;
  transitionOnly?: boolean;
  project?: string;
  ticket?: string;
}

export async function ticketUpdateCmd(
  opts: TicketUpdateOptions,
  deps: MainDeps,
): Promise<void> {
  let reportData: Record<string, unknown> = {};
  if (opts.result) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(opts.result, 'utf-8'));
      // Valid JSON is not necessarily a report. A bare `null` or a top-level
      // array parses fine and then gets indexed: `null` threw a raw TypeError
      // out of the handler, and an array silently defaulted every field. Both
      // belong on the same "could not read result file" path as a parse error.
      reportData = asReportObject(parsed);
    } catch (exc) {
      // #1040: an error report belongs on stderr.
      deps.err(
        pc.red(
          // #2004: a parse or read error quotes the file, so name its kind.
          `Could not read result file '${text(opts.result)}': ${exc instanceof SyntaxError ? jsonErrorReason(exc) : exc instanceof Error && 'code' in exc ? systemErrorReason(exc) : text(exc instanceof Error ? exc.message : String(exc))}`,
        ),
      );
      throw new CliExitError(1);
    }
  }

  const testFile = opts.testFile;
  const suiteName =
    (reportData['suite_name'] as string) ?? (testFile || 'unknown');
  const envName =
    (reportData['env'] as string) ?? deps.env['CANARY_ENV'] ?? 'unknown';
  let rawResult = String(reportData['result'] ?? 'FAIL').toUpperCase();
  if (!['PASS', 'FAIL', 'PARTIAL'].includes(rawResult)) rawResult = 'FAIL';

  const passedNames = (reportData['passed_names'] as string[]) ?? [];
  const failedPairs = (reportData['failed_names'] as unknown[]) ?? [];
  const failedNames: [string, string][] = failedPairs.map((item) =>
    Array.isArray(item) && item.length >= 2
      ? [String(item[0]), String(item[1])]
      : [String(item), 'unknown'],
  );

  // #1748: coerce before the zero guard below -- `"0"`, `null`, `-1` or
  // `"abc"` would each slip past a strict `=== 0`. Anything that is not a
  // finite count above zero is treated as zero tests.
  const rawTotal =
    'total' in reportData
      ? Number(reportData['total'])
      : passedNames.length + failedNames.length;
  const reportedTotal =
    Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : 0;

  const summary = new RunSummary({
    suite_name: suiteName,
    env: envName,
    result: rawResult as 'PASS' | 'FAIL' | 'PARTIAL',
    passed: (reportData['passed'] as number) ?? passedNames.length,
    total: reportedTotal,
    flaky_count: (reportData['flaky_count'] as number) ?? 0,
    duration_s: Number(reportData['duration_s'] ?? 0.0),
    test_file: testFile ?? (reportData['test_file'] as string) ?? '',
    report_url: (reportData['report_url'] as string | null) ?? null,
    passed_names: passedNames,
    failed_names: failedNames,
    ticket_key: opts.ticket ?? null,
    project_key: opts.project ?? null,
  });

  // #1748: a 0-of-0 run verified nothing, so it may not post "PASS (0/0
  // tests)" or move a ticket to qa_passed. `total` defaults to 0 when the
  // report omits it, which is how `{"result":"PASS"}` alone used to transition.
  // FAIL is exempt on purpose: it never transitions, and a runner that died
  // before counting anything is exactly the failure a ticket should hear about
  // (no `--result` is documented as FAIL, #1413). Abstaining there would
  // swallow a red signal to avoid a green one.
  if (summary.total === 0 && rawResult !== 'FAIL') {
    abstain(
      `The run reported 0 tests (result ${rawResult}), so there is nothing to ` +
        'report: no comment was posted and no ticket was transitioned. Pass ' +
        '--result with a report that counts the tests it ran.',
      deps,
      false,
    );
  }

  const updater = deps.makeTicketUpdater();
  const updateResult = await updater.update(summary, {
    dryRun: opts.dryRun ?? false,
    commentOnly: opts.commentOnly ?? false,
    transitionOnly: opts.transitionOnly ?? false,
  });

  // #2000: a message quotes the ticket key and the comment body: keep lines.
  for (const msg of updateResult.messages) deps.out(block(msg));

  if (!opts.dryRun) renderTicketUpdate(updateResult, opts, deps);

  const exitCode = ticketUpdateExitCode(updateResult, opts);
  if (exitCode === EXIT_ABSTAINED) {
    abstain(abstainRemedy(updateResult), deps, false);
  }
  if (exitCode !== 0) throw new CliExitError(exitCode);
}

/** The first fix step for a run that did nothing. */
function abstainRemedy(res: UpdateResult): string {
  if (res.ticket_key === null) return 'Link the run to a ticket and re-run.';
  return res.transition.reason === NO_JIRA_STEP_REASON
    ? 'Drop --transition-only to post the comment.'
    : 'Configure the Jira credentials and re-run.';
}

/** Whether nothing was asked for that this ticket could take (#1552). */
function nothingToDo(res: UpdateResult, opts: TicketUpdateOptions): boolean {
  if (res.ticket_key === null) return true;
  return (
    opts.transitionOnly === true &&
    res.transition.reason === NO_JIRA_STEP_REASON
  );
}

/** Whether this run owed a comment that has not been posted. */
function commentMissing(res: UpdateResult, opts: TicketUpdateOptions): boolean {
  // No ticket key is the "no linkage" skip, which already says so itself.
  return !opts.transitionOnly && res.ticket_key !== null && !res.comment_posted;
}

/** Report what a live run did; a dry run has only the updater's messages. */
function renderTicketUpdate(
  res: UpdateResult,
  opts: TicketUpdateOptions,
  deps: MainDeps,
): void {
  if (res.comment_posted) {
    deps.out(`${pc.green(CHECK)} Comment posted to ${text(res.ticket_key)}`);
  } else if (commentMissing(res, opts)) {
    // #1040: a failure report belongs on stderr.
    deps.err(
      `${pc.yellow(WARN)}  Comment not posted to ${text(res.ticket_key)}`,
    );
  }
  const tr = res.transition;
  if (tr.attempted && tr.succeeded) {
    deps.out(
      `${pc.green(CHECK)} Transitioned ${text(res.ticket_key)}: "${text(tr.from_status)}" ${ARROW} "${text(tr.to_status)}"`,
    );
  } else if (tr.attempted && !tr.succeeded) {
    deps.out(`${pc.yellow(WARN)}  Transition failed: ${text(tr.reason)}`);
  }
}

/**
 * The `ticket-update` exit code, so a CI step gating on `$?` sees what happened
 * (#1283, #1413). Exit 1 when an action failed or a dry run shows it would. A
 * confirmed dry-run transition is attempted-but-not-succeeded by design, which
 * is why it is told apart by reason, not by the dry-run flag: an unreachable
 * target is the same shape and the real run would reject it.
 *
 * No linked ticket abstains (3), and so does `--transition-only` on a GitHub
 * ticket, which has no Jira step. So do missing credentials: nothing was
 * reached, so this is not a verdict on the ticket. Each action's credentials excuse only that action,
 * since `--project` can give the two different ones. Failures outrank the
 * abstention, and so does the other action having run (or, in a dry run, being
 * able to), because "nothing happened" would then be false. So exit 3 always
 * means Jira was contacted zero times.
 */
function ticketUpdateExitCode(
  res: UpdateResult,
  opts: TicketUpdateOptions,
): number {
  const tr = res.transition;
  const transitionFailed =
    tr.reason.startsWith(WARN) ||
    (tr.attempted && !tr.succeeded && tr.reason !== DRY_RUN_REASON);
  const commentBlocked = res.comment_credentials_missing;
  const commentFailed = commentMissing(res, opts) && !commentBlocked;
  if (transitionFailed || commentFailed) return 1;
  if (nothingToDo(res, opts)) return EXIT_ABSTAINED;
  if (!commentBlocked && !tr.credentials_missing) return 0;
  // A dry run marks a comment it would post as posted, whatever the credentials.
  const commentRan = res.comment_posted && !commentBlocked;
  const transitionRan = tr.succeeded || tr.reason === DRY_RUN_REASON;
  return commentRan || transitionRan ? 1 : EXIT_ABSTAINED;
}

/**
 * Narrow a parsed result file to a report object, or throw onto the caller's
 * "could not read result file" path. Valid JSON is not necessarily a report: a
 * bare `null` or a top-level array used to be indexed directly (#895), and a
 * non-array `passed_names` / `failed_names` reached `.map` and escaped the
 * handler as a raw TypeError.
 */
function asReportObject(parsed: unknown): Record<string, unknown> {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('expected a JSON object at the top level');
  const report = parsed as Record<string, unknown>;
  for (const key of ['passed_names', 'failed_names']) {
    const v = report[key];
    if (v !== undefined && v !== null && !Array.isArray(v))
      throw new Error(`expected '${key}' to be an array`);
  }
  return report;
}

/** Python string `<`/`>` comparison (stable code-unit order). */
function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
