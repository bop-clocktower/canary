/**
 * `canary history push` and `canary history migrate` -- the two subcommands
 * that move already-captured history INTO the remote store.
 *
 * One of the four subcommand-family modules the `history` command root was
 * split into for #1074; see `../cli.ts` for the seam and the rule. They share
 * this module because they share the field filters: both read records written
 * by something else (a local v2 NDJSON file, a v1 aggregate file) and both
 * have to project them onto the Python dataclass shape before pushing.
 *
 * Named `cli.ts` on purpose, following `../retention/cli.ts`: layer binding is
 * by filename (`ts/src/**\/*cli*.ts` is the `cli` layer, first match wins), and
 * this module imports `cli-common`.
 *
 * Python->TS fidelity: `rich.print("[green]x[/green]")` -> `pc.green('x')`;
 * picocolors strips color on a non-TTY sink, so the plain text is
 * byte-identical to rich's markup stripping. Neither command renders a table,
 * so both are reproduced byte-for-byte.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { Command, Option } from 'commander';
import pc from 'picocolors';

import { CliExitError, jsonIndent2, text } from '../../cli-common.js';
import { gateOutcome } from '../../core/gate-result.js';
import { makeRunId, type RunInput, type TestResultInput } from '../schema.js';
import type { HistoryDeps } from '../cli-deps.js';

const DEFAULT_HISTORY_FILE = 'test-results/reports/history-v2.jsonl';

/** Every field of the Python `RunRecord` dataclass (the push/migrate filter). */
const RUN_FIELDS: readonly (keyof RunInput)[] = [
  'run_id',
  'suite',
  'repo',
  'branch',
  'commit_sha',
  'timestamp',
  'total',
  'passed',
  'failed',
  'flaky',
  'skipped',
  'commit_message',
  'env',
  'base_url',
  'duration_ms',
  // Not a Python field: #604's reader stamp, preserved so a pushed record keeps
  // whatever measurability it arrived with.
  'reporter_format',
];

/** Every field of the Python `TestResult` dataclass. */
const RESULT_FIELDS: readonly (keyof TestResultInput)[] = [
  'run_id',
  'suite',
  'repo',
  'test_name',
  'test_file',
  'status',
  'area',
  'failure_category',
  'error_text',
  'retry_count',
  'duration_ms',
  'tags',
];

function pick<T>(src: Record<string, unknown>, fields: readonly string[]): T {
  const kept = fields.filter((f) => Object.hasOwn(src, f));
  return Object.fromEntries(kept.map((f) => [f, src[f]])) as T;
}

// --- push --------------------------------------------------------------------

interface PushOptions {
  dbUrl?: string;
  dryRun?: boolean;
}

async function pushCmd(
  historyFile: string,
  opts: PushOptions,
  deps: HistoryDeps,
): Promise<void> {
  if (!existsSync(historyFile)) {
    deps.out(`${pc.red('Not found:')} ${text(historyFile)}`);
    throw new CliExitError(1);
  }

  const records: Record<string, unknown>[] = [];
  for (const raw of readFileSync(historyFile, 'utf-8').split('\n')) {
    const line = raw.trim();
    if (line) records.push(JSON.parse(line) as Record<string, unknown>);
  }

  // #1940: zero runs pushes nothing on every path, so abstain (exit 3).
  if (records.length === 0) {
    const gate = gateOutcome({ checked: 0, findings: [] }, 'gate');
    deps.out(
      `${text(gate.summaryLine)} Nothing was pushed: ${text(historyFile)} holds 0 runs. ` +
        `Record one first with \`canary history record <results_file>\`.`,
    );
    throw new CliExitError(gate.exitCode);
  }

  const latest = { ...records[records.length - 1]! };
  const testsRaw = (latest['tests'] as Record<string, unknown>[]) ?? [];
  delete latest['tests'];

  const run = pick<RunInput>(latest, RUN_FIELDS);
  const results = testsRaw.map((t) => pick<TestResultInput>(t, RESULT_FIELDS));

  // #1296: no db-url means a local store AT historyFile, whose run_id dedup
  // makes this a guaranteed no-op -- `Pushed` over it would be a false green.
  // #1412: checked before --dry-run, which must not promise a refused push.
  if (!(opts.dbUrl ?? deps.env['CANARY_HISTORY_DB_URL'])) {
    const gate = gateOutcome({ checked: 0, findings: [] }, 'gate');
    deps.out(
      `${text(gate.summaryLine)} Nothing was pushed: no remote store is configured ` +
        `(pass --db-url or set CANARY_HISTORY_DB_URL).`,
    );
    throw new CliExitError(gate.exitCode);
  }
  if (opts.dryRun) {
    deps.out(
      `${pc.cyan('dry-run:')} would push run ${pc.bold(text(run.run_id))} (${results.length} tests)`,
    );
    throw new CliExitError(0);
  }
  await deps.makeStore(opts.dbUrl).pushRun(run, results);
  deps.out(
    `${pc.green('Pushed')} run ${pc.bold(text(run.run_id))} (${results.length} tests)`,
  );
}

// --- migrate -----------------------------------------------------------------

interface MigrateOptions {
  suite: string;
  repo: string;
  dbUrl?: string;
  dryRun?: boolean;
}

async function migrateCmd(
  file: string,
  opts: MigrateOptions,
  deps: HistoryDeps,
): Promise<void> {
  if (!existsSync(file)) {
    deps.out(`${pc.red('Not found:')} ${text(file)}`);
    throw new CliExitError(1);
  }

  const store = deps.makeStore(opts.dbUrl);
  // #1298: an id the store already holds is not written again (pushRun is
  // idempotent), so it counts as skipped. A backend that cannot list its runs
  // upserts instead, which does write.
  const held = (await store.readAll?.()) ?? [];
  const seen = new Set<string>(held.map((r) => r.run_id));
  let migrated = 0;
  let skipped = 0;

  for (const raw of readFileSync(file, 'utf-8').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue; // JSONDecodeError -> skip (Python does NOT bump `skipped`)
    }

    const commit = (entry['commit_short'] as string) ?? 'unknown';
    const tsStr = (entry['timestamp'] as string) ?? '';
    const parsed = Date.parse(tsStr.replace('Z', '+00:00'));
    const ts = Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);

    const runAgg = (entry['run'] as Record<string, number>) ?? {};
    const run: RunInput = {
      run_id: v1RunId(opts.suite, commit, ts, entry),
      suite: opts.suite,
      repo: opts.repo,
      branch: (entry['branch'] as string) ?? 'unknown',
      commit_sha: commit,
      timestamp: tsStr,
      total: runAgg['total'] ?? 0,
      passed: runAgg['passed'] ?? 0,
      failed: runAgg['failed'] ?? 0,
      flaky: runAgg['flaky'] ?? 0,
      skipped: runAgg['skipped'] ?? 0,
    };

    // #1298: an id the store holds or this file already produced names the
    // same run twice, and the store keeps only the first -- so it is skipped.
    if (seen.has(run.run_id)) {
      skipped += 1;
      continue;
    }
    seen.add(run.run_id);

    if (opts.dryRun) {
      deps.out(`${pc.cyan('dry-run:')} ${text(run.run_id)}`);
      migrated += 1;
      continue;
    }

    await store.pushRun(run, []);
    migrated += 1;
  }

  // #508: `Migrated 0 runs` in green is a success line over an empty
  // denominator -- the #504 shape. A file that yielded nothing was not migrated.
  if (migrated === 0) {
    const outcome = gateOutcome({ checked: 0, findings: [] }, 'advisory');
    deps.out(
      `${text(outcome.summaryLine)} No run in ${text(file)} could be migrated ` +
        `(skipped ${skipped}). Check that the file is v1 history NDJSON and ` +
        `that --suite/--repo match it.`,
    );
    return;
  }
  deps.out(`${pc.green('Migrated')} ${migrated} runs, skipped ${skipped}`);
}

/**
 * The run_id for one v1 entry (#1298). A timestamped entry keeps the Python
 * `make_run_id` shape. An untimestamped one used to take the CURRENT second,
 * so two of them for one commit collided (the store kept one, the command
 * counted two) and every re-migration minted fresh ids. It now carries a hash
 * of the entry's canonical content: distinct entries get distinct ids, and the
 * same entry gets the same id wherever it sits in whichever file, so
 * re-migrating is a no-op, as `pushRun` intends.
 */
function v1RunId(
  suite: string,
  commit: string,
  epoch: number | null,
  entry: unknown,
): string {
  if (epoch !== null) return makeRunId(suite, commit, epoch);
  const digest = createHash('sha256').update(canonical(entry)).digest('hex');
  return `${makeRunId(suite, commit, 0)}-${digest.slice(0, 12)}`;
}

/** JSON with object keys sorted at every depth, so key order cannot matter. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}

// --- registration ------------------------------------------------------------

/** Mount `history push` and `history migrate` onto the `history` command. */
export function registerPublishCommands(
  program: Command,
  deps: HistoryDeps,
): void {
  program
    .command('push')
    .description(
      'Push the most recent run from a local history file to the remote store.',
    )
    .argument(
      '[history_file]',
      'Path to local history-v2.jsonl to push to remote store.',
      DEFAULT_HISTORY_FILE,
    )
    .addOption(new Option('--db-url <url>').env('CANARY_HISTORY_DB_URL'))
    .option('--dry-run', 'Show what would be pushed without pushing.')
    .action(async (historyFile: string, opts: PushOptions) => {
      await pushCmd(historyFile, opts, deps);
    });

  program
    .command('migrate')
    .description(
      'Migrate a v1 history.jsonl (aggregate-only) into the v2 store.',
    )
    .argument('<file>', 'Path to history.jsonl (v1 format) to migrate.')
    .requiredOption('--suite <suite>', 'Suite name for these records.')
    .requiredOption(
      '--repo <repo>',
      'GitHub repo slug (e.g. acme-corp/api-service).',
    )
    .addOption(new Option('--db-url <url>').env('CANARY_HISTORY_DB_URL'))
    .option('--dry-run')
    .action(async (file: string, opts: MigrateOptions) => {
      await migrateCmd(file, opts, deps);
    });
}
