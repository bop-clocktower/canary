#!/usr/bin/env node
// canary-test-reporter -- Playwright JSON -> Markdown + JSON report. Ported
// behavior-for-behavior from the Python original.
//
//   --results <path>        required: Playwright JSON results file
//   --markdown-out <path>   write Markdown report to file (stdout if neither
//                           --markdown-out nor --json-out is given)
//   --json-out <path>       write JSON report to file
//   --no-flavor             omit the voiced Markdown footer (also
//                           CANARY_NO_FLAVOR=1 / NO_FLAVOR=1)
//
// Exit code: 1 when any test failed; 3 (abstained) when no test executed --
// zero tests listed, or every one skipped (#1934); else 0.
//
// Invoked via `canary skills run canary-test-reporter -- --results <json>`.

import fs from 'node:fs';

import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
} from '../../../lib/parse-args.mjs';
import { parseResults } from './parse.mjs';
import { renderMarkdown } from './render.mjs';
import { renderJson } from './json_report.mjs';
import { DEFAULT_LINES_PATH, voiceFooter } from './voice.mjs';
import { isMain } from '../../../lib/is-main.mjs';

const PREFIX = 'canary-test-reporter:';
const DASH = '\u2014'; // em dash

/** Exit code reserved family-wide for "abstained" (ADR 0009, #508 D4). */
const EXIT_ABSTAINED = 3;

// #508 convention line (the same wording as ts/src/core/gate-result.ts and
// the other skill CLIs).
const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

const USAGE =
  'usage: canary-test-reporter [-h] --results PATH [--markdown-out PATH]\n' +
  '                            [--json-out PATH] [--no-flavor]\n' +
  '\n' +
  'Playwright JSON results -> Markdown + JSON test report.';

/**
 * `--results` is required; the optional writers default to null so main can
 * tell "not asked for" from "asked for, empty". The four shared invariants live
 * in the shared parser (#479).
 */
export const CLI_SPEC = {
  prog: 'canary-test-reporter',
  booleans: { '--no-flavor': 'noFlavor' },
  values: {
    '--results': { key: 'results' },
    '--markdown-out': { key: 'markdownOut' },
    '--json-out': { key: 'jsonOut' },
  },
  required: ['--results'],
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

  if (!fs.existsSync(args.results)) {
    console.error(`${PREFIX} results file not found: ${args.results}`);
    return 1;
  }

  let data;
  try {
    data = parseResults(args.results);
  } catch (exc) {
    console.error(`${PREFIX} ${exc.message}`);
    return 1;
  }

  // Voice is appended to the Markdown only, after every machine output input
  // is fixed: the JSON and the exit code below never see it (#340 invariant).
  const markdown =
    renderMarkdown(data) +
    voiceFooter(data, {
      env: process.env,
      noFlavor: args.noFlavor,
      linesPath: process.env.CANARY_VOICE_LINES || DEFAULT_LINES_PATH,
    });

  if (args.markdownOut) {
    fs.writeFileSync(args.markdownOut, markdown, 'utf8');
  } else if (!args.jsonOut) {
    // Python `print(markdown, end="")` -- no trailing newline is added.
    process.stdout.write(markdown);
  }

  if (args.jsonOut) {
    fs.writeFileSync(args.jsonOut, renderJson(data), 'utf8');
  }

  return exitCodeFor(data);
}

/**
 * 1 when any test failed; 3 (abstained) when no test executed, because a run
 * that checked nothing is not a pass (#1934); else 0. The reports are already
 * written, so an abstention still leaves them for the job's artifacts.
 */
function exitCodeFor(data) {
  if (data.failed > 0) return 1;
  if (data.total - data.skipped > 0) return 0;
  console.error(`${PREFIX} ${abstainedText(data.total)}`);
  return EXIT_ABSTAINED;
}

/** The collapsed denominator, why it collapsed, then the convention line. */
function abstainedText(total) {
  const why =
    total === 0
      ? 'the results file lists no test'
      : 'every test in the results file was skipped';
  return (
    `ABSTAINED: 0 of ${total} test${total === 1 ? '' : 's'} executed ` +
    `${DASH} ${why}.\n${ABSTAINED_LINE}`
  );
}

// Direct execution (the skill runner execs this file via its shebang).
//
// `process.exitCode`, not `process.exit()`: a large `--json` payload exceeds
// the pipe buffer, and `process.exit` tears the process down mid-write, leaving
// truncated JSON that still exits 0 (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
