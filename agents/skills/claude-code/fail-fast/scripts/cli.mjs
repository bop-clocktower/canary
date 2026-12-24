#!/usr/bin/env node
// canary-fail-fast -- surface test failures fast and loud. Ported behavior-for-
// behavior from the Python original.
//
// Two halves:
//   --config <playwright.config.*>  audit fail-fast knobs (maxFailures/forbidOnly/
//                                   retries); print recommendations (read-only).
//   --results <playwright.json>     print a loud, categorized failure digest to
//                                   the CI log + ::error annotations; exit non-
//                                   zero on any failure so the step fails;
//                                   exit 3 (abstained) when no test executed.
//
// At least one of --config / --results is required. Self-contained -- no
// external skill dependency.
//
// Invoked via `canary skills run canary-fail-fast -- --results <json> [--config <path>]`.

import fs from 'node:fs';

import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
} from '../../../lib/parse-args.mjs';
import { parseRun } from './parse.mjs';
import { buildDigest } from './digest.mjs';
import { checkConfig } from './fastfail_check.mjs';
import { logNote, logText } from '../../../lib/ci-log.mjs';
import { isMain } from '../../../lib/is-main.mjs';
import { systemErrorReason } from '../../../lib/hardening/errors.mjs';

const PREFIX = 'canary-fail-fast:';
const DASH = '\u2014'; // em dash (see digest.mjs)

const USAGE =
  'usage: canary-fail-fast [-h] [--results PATH] [--config PATH]\n' +
  '\n' +
  'Fail-fast config audit + loud run-end failure digest.';

/**
 * Both value flags are optional here -- main enforces "at least one of
 * --results / --config" itself, because argparse has no vocabulary for that.
 * The four shared invariants live in the shared parser (#479).
 */
export const CLI_SPEC = {
  prog: 'canary-fail-fast',
  values: {
    '--results': { key: 'results' },
    '--config': { key: 'config' },
  },
};

const parseArgs = createParser(CLI_SPEC);

export function main(argv = []) {
  const { opts: args, help, error } = parseArgs(argv);

  if (help) {
    console.log(USAGE);
    return 0;
  }
  if (error) {
    console.error(formatUsageError(CLI_SPEC.prog, error));
    return EXIT_USAGE;
  }

  if (!args.results && !args.config) {
    console.error(
      logNote(
        `${PREFIX} nothing to do ${DASH} pass --results and/or --config.`,
      ),
    );
    return 1;
  }

  if (args.config && auditConfig(args.config) !== 0) return 1;
  return args.results ? digestFailures(args.results) : 0;
}

/** Config audit: print recommendations. 0, or 1 when the file is unreadable. */
function auditConfig(configPath) {
  let text;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch (exc) {
    console.error(
      logNote(`${PREFIX} cannot read config: ${systemErrorReason(exc)}`),
    );
    return 1;
  }
  const recs = checkConfig(text);
  if (recs.length) {
    console.log('Fail-fast config recommendations:');
    for (const r of recs) console.log(logText(`  - ${r}`));
  } else {
    console.log('Fail-fast config OK.');
  }
  return 0;
}

/**
 * Failure digest: print it and return its exit code -- 1 on a failure or
 * unreadable input, 3 when no test executed (#1934), else 0.
 */
function digestFailures(resultsPath) {
  if (!fs.existsSync(resultsPath)) {
    console.error(logNote(`${PREFIX} results file not found: ${resultsPath}`));
    return 1;
  }
  let run;
  try {
    run = parseRun(resultsPath);
  } catch (exc) {
    console.error(logNote(`${PREFIX} ${exc.message}`));
    return 1;
  }
  const d = buildDigest(run.failures, run);
  console.log(logText(d.text));
  // Commands on purpose, built by `annotation()`: never wrapped.
  for (const annotation of d.annotations) console.log(annotation);
  return d.exitCode;
}

// Direct execution (the skill runner execs this file via its shebang).
//
// `process.exitCode`, not `process.exit()`: a large `--json` payload exceeds
// the pipe buffer, and `process.exit` tears the process down mid-write, leaving
// truncated JSON that still exits 0 (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
