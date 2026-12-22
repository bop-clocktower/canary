/**
 * #1756: no diff path can forge a workflow command on ANY guardian output.
 *
 * Git allows CR and LF in a file name and quotes them C-style in a diff
 * (`+++ "b/src/x\n::error::pwned.ts"`), which the diff reader unquotes back
 * into a real newline. #1755 escaped the unverified-code lines only; every
 * other line that interpolated a diff path (the findings rows, the sticky body
 * echoed to the log and the step summary, the `::warning::` annotations)
 * still printed it raw, so a PR could open its own `::error::` command in the
 * `guardian` job. This is the class-level check: whatever the surface, the only
 * lines that start with `::` are the ones guardian meant to write.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { renderFindings } from '../src/guardian/pr-check.js';
import { degradationAnnotation } from '../src/guardian/pr-comment.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';

// The payload a hostile file name smuggles in: CR/LF, then a workflow command.
const PAYLOAD = '\n::error::pwned\r\n::warning::pwned';

/** A one-file added-lines diff whose path git had to C-quote. */
function addQuoted(path: string, lines: string[]): string {
  const q = path.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  return (
    `diff --git "a/${q}" "b/${q}"\n` +
    `new file mode 100644\n` +
    `index 0000000..2222222\n` +
    `--- /dev/null\n` +
    `+++ "b/${q}"\n` +
    `@@ -0,0 +1,${lines.length} @@\n` +
    lines.map((l) => `+${l}\n`).join('')
  );
}

const SOURCE = addQuoted(`src/calc${PAYLOAD}.ts`, [
  'export function add(a: number, b: number): number {',
  '  return a + b;',
  '}',
]);
const HOOK = addQuoted(`hooks/siren${PAYLOAD}.sh`, ['#!/bin/sh', 'echo hi']);
const DOC = addQuoted(`docs/guide${PAYLOAD}.md`, ['# Guide']);

/** Every line, on every stream, that a runner would parse as a command. */
function commandLines(...outputs: string[]): string[] {
  return outputs
    .flatMap((o) => o.split(/\r\n|\r|\n/))
    .filter((l) => l.startsWith('::'));
}

/** The hostile payload must never begin a line of its own. */
function expectNoForgedCommand(...outputs: string[]): void {
  for (const l of commandLines(...outputs)) {
    expect(l).not.toMatch(/^::(error|warning)::pwned/);
    expect(l).toMatch(/^::(warning|notice)[ :]/);
  }
  // Nor may it begin a step-summary line or a table row of its own.
  for (const o of outputs) {
    expect(o).not.toMatch(/(^|[\r\n])::(error|warning)::pwned/);
  }
}

let tmp: string;
let summary: string;
beforeEach(() => {
  tmp = mkTmp();
  summary = join(tmp, 'summary.md');
  writeFileSync(summary, '', 'utf-8');
});
afterEach(() => {
  rmTmp(tmp);
});

describe('a hostile diff path forges no workflow command (#1756)', () => {
  it.each(['text', 'comment', 'json'])(
    'pr-check --format %s, on stdout, stderr and the step summary',
    async (format) => {
      const res = await invokeGuardian(
        ['pr-check', '--diff', '-', '--format', format],
        {
          input: SOURCE + HOOK + DOC,
          cwd: tmp,
          env: { GITHUB_STEP_SUMMARY: summary },
        },
      );
      // The path is still reported -- just visibly, never as a new line.
      expect(res.stdout + res.stderr).toContain('pwned');
      expectNoForgedCommand(
        res.stdout,
        res.stderr,
        readFileSync(summary, 'utf-8'),
      );
    },
  );

  it('the sticky body echoed with no PR context', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--post-comment'],
      {
        input: SOURCE + DOC,
        cwd: tmp,
        env: { GITHUB_STEP_SUMMARY: summary },
      },
    );
    expect(res.stdout).toContain('pwned');
    expectNoForgedCommand(
      res.stdout,
      res.stderr,
      readFileSync(summary, 'utf-8'),
    );
  });

  it('the abstention surfaces (skipped line, unverified-code notice)', async () => {
    const res = await invokeGuardian(['pr-check', '--diff', '-'], {
      input: HOOK + DOC,
      cwd: tmp,
      env: { GITHUB_STEP_SUMMARY: summary },
    });
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('pwned');
    expectNoForgedCommand(
      res.stdout,
      res.stderr,
      readFileSync(summary, 'utf-8'),
    );
  });

  it('renders each finding row on exactly one line', () => {
    const finding = {
      path: `src/a${PAYLOAD}.ts`,
      unit: `src/a${PAYLOAD}.ts`,
      severity: 'high',
      evidence: `no test file references a${PAYLOAD}`,
      suggestion: `add a test for a${PAYLOAD}`,
      fidelity: 'heuristic',
      uncovered_lines: [],
      added_ranges: [[1, 2]],
      suppressed: false,
    } as unknown as Parameters<typeof renderFindings>[0][number];
    for (const fmt of ['text', 'comment']) {
      const out = renderFindings([finding], fmt);
      expect(out).not.toMatch(/\r/);
      expectNoForgedCommand(out);
      // #1956: the sticky puts the path through `plain` (LF -> space); the
      // terminal shows it with `visible`.
      expect(out).toContain(
        fmt === 'text' ? '\\x0a::error::pwned' : 'src/a ::error::pwned',
      );
    }
  });

  it('a ::warning:: annotation encodes its data the way @actions/core does', () => {
    const line = degradationAnnotation(`notice${PAYLOAD} 5%`);
    expect(line.split(/\r\n|\r|\n/)).toHaveLength(1);
    expect(line).toBe(
      '::warning::notice%0A::error::pwned%0D%0A::warning::pwned 5%25',
    );
  });
});
