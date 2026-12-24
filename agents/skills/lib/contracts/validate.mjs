#!/usr/bin/env node
// Validator for the canary QA data contract (#1151, ADR 0035):
// canary.run/1, canary.assessment/1, canary.site/1.
//
// Zero dependencies, so a producer's CI or site-deploy.yml can run it from
// the shipped skills tree with nothing installed. This file is the CLI; the
// API (validateDocument, validateText) lives in document.mjs and is
// re-exported here, so existing importers are unchanged.
//
// Exit codes (CLI): 0 valid (a warning never refuses), 1 refused (invalid OR unparseable; a parse
// failure is never a pass), 2 usage or unreadable input. There is no exit 3:
// a parsed document always has a denominator of at least 1 (fork N).

import { readFileSync, readSync } from 'node:fs';
import process from 'node:process';

import { isMain } from '../is-main.mjs';
import {
  createParser,
  EXIT_USAGE,
  formatUsageError,
  logJson,
  logNote,
} from '../parse-args.mjs';
import {
  LAYERS,
  problemLine,
  validateDocument,
  validateText,
} from './document.mjs';

export { validateDocument, validateText };

// Output goes through `globalThis.console`, not a bare `console`: this lib is
// vendored into consumer repos whose lint declares no Node globals (#1234),
// and `globalThis` is an ES builtin. Not imported from node:console either:
// that adds a module edge (the perf coupling rule counts it) and bypasses a
// test runner that swaps the global console.

/** @import { Parsed } from '../parse-args.types.d.mts' */
/** @import { Verdict } from './validator.d.mts' */

const PROG = 'canary-contracts-validate';

const HELP = `usage: ${PROG} [-h] [--layer {run,assessment,site}] [--json] [file]

Validate one canary QA contract document (canary.run/1, canary.assessment/1,
canary.site/1). Reads stdin when file is omitted or '-'.

exit codes: 0 valid (warnings included) · 1 refused (invalid or unparseable) · 2 usage or unreadable file/stdin`;

const parse = createParser({
  prog: PROG,
  booleans: { '--json': 'json' },
  values: { '--layer': { key: 'layer' } },
  positionals: { key: 'files' },
});

/** @param {Parsed} parsed */
function argsProblem(parsed) {
  if (parsed.error) return parsed.error;
  if (parsed.positionals.length > 1) {
    return `unrecognized arguments: ${parsed.positionals.slice(1).join(' ')}`;
  }
  const { layer } = parsed.opts;
  if (layer !== null && !LAYERS.includes(/** @type {string} */ (layer))) {
    return `argument --layer: invalid choice: '${layer}' (choose from ${LAYERS.join(', ')})`;
  }
  return null;
}

/**
 * An unreadable input (a file, or stdin redirected from a directory) is exit 2.
 * @param {string | undefined} file
 * @param {() => string} readStdin
 * @returns {{ text: string, error?: undefined } | { text?: undefined, error: string }}
 */
function readInput(file, readStdin) {
  const fromStdin = file === undefined || file === '-';
  try {
    return { text: fromStdin ? readStdin() : readFileSync(file, 'utf8') };
  } catch (err) {
    const what = fromStdin ? 'stdin' : file;
    return {
      error: `cannot read ${what}: ${/** @type {NodeJS.ErrnoException} */ (err).code ?? /** @type {Error} */ (err).message}`,
    };
  }
}

/**
 * @param {Verdict} res
 * @param {unknown} json
 */
function printVerdict(res, json) {
  if (json) {
    globalThis.console.log(logJson(JSON.stringify(res)));
  } else if (res.valid) {
    const noun = res.checked === 1 ? 'record' : 'records';
    for (const w of res.warnings)
      globalThis.console.error(logNote(`warning: ${problemLine(w)}`));
    const warned = res.warnings.length
      ? `, ${res.warnings.length} warning(s)`
      : '';
    globalThis.console.log(
      logNote(
        `valid ${res.contract}: ${res.checked} ${noun} checked, 0 errors${warned}`,
      ),
    );
  } else {
    for (const e of res.errors)
      globalThis.console.error(logNote(problemLine(e)));
    globalThis.console.error(logNote(`refused: ${res.errors.length} error(s)`));
  }
}

/**
 * Stdin read to EOF (#1617). Importing `node:process` leaves a piped stdin
 * non-blocking, so `readFileSync(0)` threw EAGAIN when the payload was late
 * and a valid document was refused as unreadable. This retries EAGAIN with a
 * short sleep; any other error propagates to readInput's usage error. Inline
 * and built on ES typed arrays rather than a lib module or `node:buffer`:
 * either extra import pushes this file past the perf coupling threshold.
 *
 * @returns {string}
 */
function readStdinToEof() {
  /** @type {Uint8Array[]} */
  const chunks = [];
  const buf = new Uint8Array(64 * 1024);
  for (;;) {
    /** @type {number} */
    let bytes;
    try {
      bytes = readSync(0, buf, 0, buf.length, null);
    } catch (err) {
      const code = /** @type {{ code?: string }} */ (err).code;
      if (code === 'EAGAIN') {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
        continue;
      }
      if (code === 'EOF') break;
      throw err;
    }
    if (bytes === 0) break;
    chunks.push(buf.slice(0, bytes));
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new globalThis.TextDecoder('utf-8', { ignoreBOM: true }).decode(all);
}

/**
 * @param {string[]} [argv]
 * @param {{readStdin?: () => string}} [io] injectable for in-process tests
 * @returns {number} exit code
 */
export function main(argv = process.argv.slice(2), io = {}) {
  const readStdin = io.readStdin ?? readStdinToEof;
  const parsed = parse(argv);
  if (parsed.help) {
    globalThis.console.log(HELP);
    return 0;
  }
  const problem = argsProblem(parsed);
  const input = problem ? null : readInput(parsed.positionals[0], readStdin);
  const usage = problem ?? input?.error;
  if (usage || !input) {
    globalThis.console.error(
      formatUsageError(PROG, /** @type {string} */ (usage)),
    );
    return EXIT_USAGE;
  }
  const res = validateText(/** @type {string} */ (input.text), {
    layer: /** @type {string | null} */ (parsed.opts.layer),
  });
  printVerdict(res, parsed.opts.json);
  return res.valid ? 0 : 1;
}

// `process.exitCode`, not `process.exit()`: exit tears the process down
// mid-write and truncates a large piped --json payload (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main();
}
