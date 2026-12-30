#!/usr/bin/env node
/**
 * Runs this package's tests under coverage, enforces the floors in `.c8rc.json`
 * and writes `coverage/lcov.info` with repo-relative paths for the PR guardian
 * (#1444, ADR 0024). `npm run test:coverage` compiles first: the tests import
 * the compiled `dist/`, and its inline source maps lead back to `src/*.ts`.
 *
 * c8, not node's `--experimental-test-coverage`: through a source map, node 22
 * reports module-level code that ran as not covered (`export const A = 1`).
 *
 * The floors follow the rule in `ts/vitest.config.ts`: 1 to 1.5 points under
 * the measured value, never lowered to pass. Measured 2026-12-23, the same in
 * five runs: lines and statements 97.07, functions 95.60, branches 90.79.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

const LCOV = 'coverage/lcov.info';
const TESTS = 'scripts/__tests__/*.test.js';

/** What tsc writes in a file of interfaces only: `"use strict"`, `__esModule`. */
const PREAMBLE =
  /^(?:(['"])use strict\1|Object\.defineProperty\(exports, "__esModule", .*\));$/;

/** True if tsc emitted no code for `file`: interfaces only, nothing to run. */
function isTypeOnly(file) {
  const js = file.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js');
  if (!existsSync(js)) throw new Error(`${js} is missing; compile first`);
  // Parsed, not matched: a pattern for comments can run over code between two.
  const code = readFileSync(js, 'utf8');
  const parsed = ts.createSourceFile(js, code, ts.ScriptTarget.Latest);
  return parsed.statements.every((s) => PREAMBLE.test(s.getText(parsed)));
}

/** `--junit <file>` also writes each test's time, which `canary audit` reads. */
function junitArgs() {
  const { junit } = parseArgs({
    options: { junit: { type: 'string' } },
  }).values;
  if (junit === undefined) return [];
  mkdirSync(dirname(junit), { recursive: true });
  const reporter = new URL(
    '../../scripts/node-junit-reporter.mjs',
    import.meta.url,
  );
  return [
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${fileURLToPath(reporter)}`,
    `--test-reporter-destination=${junit}`,
  ];
}

/** Problems with the report itself; the floors are c8's to enforce. */
function checkReport(expected) {
  if (!existsSync(LCOV)) return [`${LCOV} was not written`];
  const report = readFileSync(LCOV, 'utf8').replace(/\\/g, '/');
  const listed = new Set(report.match(/(?<=^SF:).*$/gm));
  writeFileSync(
    LCOV,
    report.replace(/^SF:/gm, `SF:${basename(process.cwd())}/`),
  );
  const missing = expected.filter((file) => !listed.has(file));
  return missing.map((file) => `${file} is not in the report`);
}

const sources = readdirSync('src', { recursive: true })
  .map((file) => `src/${file.replace(/\\/g, '/')}`)
  .filter((file) => file.endsWith('.ts'));
const typeOnly = sources.filter(isTypeOnly);
const measured = sources.filter((file) => !typeOnly.includes(file));
if (measured.length === 0) {
  console.error('npm coverage: 0 source files to measure; this is not a pass.');
  process.exit(1);
}

// A report left from an earlier run must not pass for this one's.
rmSync(LCOV, { force: true });
const c8 = createRequire(import.meta.url).resolve('c8/bin/c8.js');
// An explicit exclude replaces c8's default list, which drops `test-*.ts`.
const exclude = ['src/**/*.d.ts', ...typeOnly].flatMap((f) => ['--exclude', f]);
const run = [process.execPath, '--test', ...junitArgs(), TESTS];
const { status } = spawnSync(process.execPath, [c8, ...exclude, ...run], {
  stdio: 'inherit',
});
const problems = checkReport(measured);
for (const problem of problems) console.error(`npm coverage: ${problem}`);
console.log(
  `npm coverage: ${measured.length} source file(s) measured, ` +
    `${typeOnly.length} type-only skipped (${typeOnly.join(', ') || 'none'})`,
);
process.exit(status || (problems.length > 0 ? 1 : 0));
