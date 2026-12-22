/**
 * `canary permission-matrix <model.yaml>` (#857).
 *
 * Writes the generated Playwright suite even when cells are undeclared (as
 * `test.fixme`, so they are counted), then exits 3: a matrix with holes cannot
 * verify the boundary it describes, and must not read as a clean generation.
 * A model that expands to zero cells also exits 3, but writes nothing (#1937).
 * A model it cannot read, parse or validate exits 2 (usage), never 1 (#2054).
 */

import { readFileSync, writeFileSync } from 'node:fs';

import { Command } from 'commander';
import pc from 'picocolors';

import { CliExitError, jsonIndent2, text } from './cli-common.js';
import { EXIT_ABSTAINED, gateOutcome } from './core/gate-result.js';
// The module, not the hardening barrel: the barrel is at the perf fan-in
// threshold (20 importers), and this is the only helper needed here.
import { systemErrorReason } from './core/hardening/errors.js';
import {
  expandMatrix,
  parseMatrix,
  probedCells,
  renderPlaywright,
  type Cell,
  type MatrixModel,
} from './core/permission-matrix.js';
import { WARN, type MainDeps } from './main-deps.js';

const EXIT_USAGE = 2;

interface Opts {
  out: string;
  json?: boolean;
}

function writeSuite(
  parsed: MatrixModel,
  cells: Cell[],
  undeclared: string[],
  opts: Opts,
  deps: MainDeps,
): void {
  writeFileSync(
    opts.out,
    renderPlaywright(cells, parsed.existenceProbes),
    'utf-8',
  );
  const cross = cells.filter((c) => c.actingTenant !== c.targetTenant).length;
  const probes = probedCells(cells, parsed.existenceProbes).length;
  deps.out(
    `Wrote ${cells.length} cell test(s)` +
      (probes > 0 ? ` + ${probes} existence probe(s)` : '') +
      ` to ${text(opts.out)} ` +
      pc.dim(`(${cross} cross-tenant)`),
  );
  if (undeclared.length === 0) return;
  deps.out(
    pc.bold(
      pc.yellow(
        `${WARN} ${undeclared.length} UNDECLARED cell(s) -- emitted as ` +
          'test.fixme; this matrix cannot verify them:',
      ),
    ),
  );
  for (const u of undeclared) deps.out(`  - ${text(u)}`);
}

/**
 * #1937: a well-formed model with `endpoints: {}` expands to 0 cells. A
 * zero-test suite would read as a complete matrix, so abstain (ADR 0009, the
 * `gen-data` "0/0 fields resolved" precedent) and write nothing. Exit 3, not a
 * usage error: the model parses; it just gives the grid nothing to verify.
 * Undeclared cells keep their own exit-3 contract below, so only the zero
 * denominator goes through `gateOutcome`.
 */
function abstainOnZeroCells(
  parsed: MatrixModel,
  cells: Cell[],
  opts: Opts,
  deps: MainDeps,
): void {
  const gate = gateOutcome({ checked: cells.length, findings: [] }, 'gate');
  if (!gate.abstained) return;
  const message = '0 cells: the model declares no endpoints; no suite written.';
  const firstStep =
    'Declare at least one endpoint, e.g. "GET /items/{id}: { admin: allow }".';
  if (opts.json) {
    deps.out(
      jsonIndent2({
        outcome: 'abstained',
        abstained: true,
        checked: 0,
        exitCode: gate.exitCode,
        message,
        firstStep,
        cells: [],
        undeclared: [],
        existenceProbes: parsed.existenceProbes,
      }),
    );
  } else {
    deps.out(pc.bold(pc.yellow(text(gate.summaryLine))));
    deps.out(`  ${message}`);
    deps.out(`  ${firstStep}`);
  }
  throw new CliExitError(gate.exitCode);
}

/**
 * js-yaml's message quotes the source around the error, so only the 1-based
 * line and column are taken from its `mark`, never its text (ADR 0051).
 */
function yamlErrorReason(e: unknown): string {
  const mark = (e as { mark?: { line: unknown; column: unknown } }).mark;
  // Number(): a position is all that may pass, even from an odd `mark`.
  const where = mark
    ? `at line ${Number(mark.line) + 1}, column ${Number(mark.column) + 1}`
    : '(no position given)';
  return `not valid YAML: YAMLException ${where}`;
}

type Problem = 'cannot read the' | 'unreadable' | 'invalid';

interface Failure {
  problem: Problem;
  reason: string;
}

/**
 * What a parse failure says about the file, or `null` for an error that is
 * canary's own bug (left to crash, exit 1). parseMatrix's own messages are
 * fixed text around a model value, made inert where they are printed.
 */
function parseFailure(e: unknown): Failure | null {
  const name = (e as { name?: unknown } | null)?.name;
  if (name === 'YAMLException') {
    return { problem: 'unreadable', reason: yamlErrorReason(e) };
  }
  if (name === 'PermissionMatrixModelError') {
    return { problem: 'invalid', reason: (e as Error).message };
  }
  return null;
}

/** One stderr line (and the outcome under --json), then exit 2 (ADR 0009). */
function usage(f: Failure, file: string, opts: Opts, deps: MainDeps) {
  if (opts.json) {
    // The path is left out: the stderr line names it, through `text`.
    const message = `${f.problem} model file: ${f.reason}`;
    deps.out(
      jsonIndent2({ outcome: 'usage-error', exitCode: EXIT_USAGE, message }),
    );
  }
  deps.err(`${f.problem} model file ${text(file)}: ${text(f.reason)}`);
  return new CliExitError(EXIT_USAGE);
}

/**
 * A model it cannot read, parse or validate is usage (exit 2), never a crash:
 * an uncaught throw exits 1, which is what a real finding looks like (#2054).
 */
function readModel(file: string, opts: Opts, deps: MainDeps): MatrixModel {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf-8');
  } catch (e) {
    const failure: Failure = {
      problem: 'cannot read the',
      reason: systemErrorReason(e),
    };
    throw usage(failure, file, opts, deps);
  }
  try {
    return parseMatrix(raw);
  } catch (e) {
    const failure = parseFailure(e);
    if (failure === null) throw e;
    throw usage(failure, file, opts, deps);
  }
}

export function buildPermissionMatrixCommand(deps: MainDeps): Command {
  return new Command('permission-matrix')
    .description(
      'Generate server-direct authz tests from a declared role x endpoint ' +
        'grid, across every acting x target tenant. Undeclared cells, or a ' +
        'model with zero cells, exit 3.',
    )
    .argument('<model>', 'YAML model: roles, tenants, endpoints grid')
    .option(
      '--out <file>',
      'where to write the Playwright suite',
      'permission-matrix.spec.ts',
    )
    .option('--json', 'Print the expanded cells as JSON instead of writing.')
    .action((model: string, opts: Opts) => {
      const parsed = readModel(model, opts, deps);
      const { cells, undeclared } = expandMatrix(parsed);
      abstainOnZeroCells(parsed, cells, opts, deps);
      if (opts.json) {
        const { existenceProbes } = parsed;
        const checked = cells.length;
        deps.out(
          jsonIndent2({
            cells,
            undeclared,
            existenceProbes,
            checked,
            // Exit 3 means abstained CLI-wide (ADR 0009), holes included.
            abstained: undeclared.length > 0,
          }),
        );
      } else {
        writeSuite(parsed, cells, undeclared, opts, deps);
      }
      if (undeclared.length > 0) throw new CliExitError(EXIT_ABSTAINED);
    });
}
