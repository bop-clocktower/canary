/**
 * #1960: the test-title sinks of `review-test`, `flake-check`,
 * `vacuity-check`, `promote-check` and `history record`, driven end to end
 * with a real test file (no stubbed linter). The title is the issue's probe
 * p02: an OSC 8 link, a bidi override, a zero-width space and a screen
 * clear. Each line that quotes it must print inert.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { expectInert } from './hostile-text-testkit.js';

// Probe p02 from #1960, byte for byte.
const P02 =
  't \u001b]8;;https://e.test\u0007click\u001b]8;;\u0007 \u202erev \u200bzw \u001b[2J';

async function inRepo(
  files: Record<string, string>,
  args: (dir: string) => string[],
): Promise<{ code: number; all: string }> {
  const dir = mkTmp();
  try {
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), body);
    }
    const res = await invokeCanary(args(dir), { cwd: dir });
    return { code: res.code, all: `${res.stdout}\n${res.stderr}` };
  } finally {
    rmTmp(dir);
  }
}

// The raw bytes sit in the source itself, as a hostile PR would put them.
const noAssertions = `it('${P02}', () => {});\n`;
const selfCompare =
  `import { expect, it } from 'vitest';\n` +
  `it('${P02}', () => { const a = 1; expect(a).toBe(a); });\n`;

describe('#1960 test-title sinks', () => {
  it('review-test prints the p02 LINT-006 line inert', async () => {
    const res = await inRepo({ 't/a.test.ts': noAssertions }, () => [
      'review-test',
      't',
    ]);
    expect(res.all).toContain('contains no assertions');
    expectInert(res.all);
  });

  it('flake-check prints a hostile test file path inert', async () => {
    // flake-check quotes the file, not the title: plant the path instead.
    const body =
      `it('x', async () => {\n` +
      `  await new Promise((r) => setTimeout(r, 500));\n` +
      `  expect(1).toBe(1);\n});\n`;
    const name = 't/e\u001b[2J\u202evil.test.ts';
    const res = await inRepo({ [name]: body }, () => ['flake-check', 't']);
    expect(res.all).toContain('FLAKE-002');
    expectInert(res.all);
  });

  it('vacuity-check prints a p02 finding and its baseline inert', async () => {
    const res = await inRepo({ 't/a.test.ts': selfCompare }, (dir) => [
      'vacuity-check',
      't',
      '--update-baseline',
      join(dir, 'vac.json'),
    ]);
    expect(res.all).toContain('Baseline');
    expectInert(res.all);
  });

  it('vacuity-check lists a p02 finding as NEW against a baseline inert', async () => {
    // An empty baseline first, so the planted finding is listed as NEW with
    // its file, rule and anchor.
    const res = await inRepo(
      {
        't/a.test.ts': selfCompare,
        'empty/b.test.ts': "it('x', () => { expect(f()).toBe(1); });\n",
      },
      (dir) => {
        writeFileSync(
          join(dir, 'vac.json'),
          JSON.stringify({
            schemaVersion: 1,
            tool: 'canary vacuity-check',
            findings: [],
          }),
        );
        return ['vacuity-check', 't', '--baseline', join(dir, 'vac.json')];
      },
    );
    expect(res.all).toContain('NEW');
    expectInert(res.all);
    // The anchor is flagged source: its hidden bytes are shown, not dropped,
    // as in the skills twin (#1959).
    expect(res.all).toContain('\\x1b]8;;');
    expect(res.all).toContain('\\u{202e}rev');
  });

  it('promote-check prints a p02 finding inert', async () => {
    const res = await inRepo({ 't/a.test.ts': noAssertions }, () => [
      'promote-check',
      't/a.test.ts',
    ]);
    expectInert(res.all);
  });

  it('history record names a p02 test without its bytes', async () => {
    const results = JSON.stringify({
      testResults: [
        {
          name: 'a.test.ts',
          assertionResults: [{ fullName: P02, title: P02, status: P02 }],
        },
      ],
    });
    const res = await inRepo({ 'r.json': results }, () => [
      ...['history', 'record', 'r.json', '--suite', 'e2e', '--repo', 'a/b'],
    ]);
    expect(res.all).toMatch(/status|record/i);
    expectInert(res.all);
  });

  it('history record names a bad results file, not its bytes', async () => {
    const res = await inRepo({ 'r.json': `{"testResults": ${P02}}` }, () => [
      ...['history', 'record', 'r.json', '--suite', 'e2e', '--repo', 'a/b'],
    ]);
    expect(res.code).not.toBe(0);
    expectInert(res.all);
    expect(res.all).not.toContain('click');
  });

  it('history record names an empty results file inert', async () => {
    const name = 'e\u001b[2J\u202er.json';
    const res = await inRepo({ [name]: '{"testResults": []}' }, () => [
      ...['history', 'record', name, '--suite', 'e2e', '--repo', 'a/b'],
    ]);
    expect(res.all).toContain('carried zero test results');
    expectInert(res.all);
  });

  it('gen-data lists a hostile unresolved property inert', async () => {
    const schema = JSON.stringify({
      type: 'object',
      properties: { id: { type: 'string' }, [P02]: {} },
    });
    const res = await inRepo({ 's.schema.json': schema }, (dir) => [
      ...['gen-data', '--schema', join(dir, 's.schema.json')],
      ...['--framework', 'vitest', '--out', join(dir, 'out')],
    ]);
    expect(res.all).toContain('no type declared');
    expectInert(res.all);
  });
});
