/**
 * The checks that start a script which ships with canary, `isolation` and
 * `time-dep` (proof-first slice 3). An answer they can't read is never a pass.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { renderCheck } from '../src/check/render.js';
import { exitCodeOf, runCheck } from '../src/check/run.js';
import { scriptDetector } from '../src/check/script-detector.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

function put(path: string, body: string): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, body);
  return full;
}

const TEST = "it('adds', () => {\n  expect(1 + 1).toBe(2);\n});\n";
const inTest = (line: string): string =>
  `it('adds', () => {\n  ${line}\n  expect(run()).toBe(2);\n});\n`;

/** Each leak is one rule's only finding in its file. */
interface Leak {
  rule: string;
  line: number;
  body: string;
  file?: string;
}
interface Check {
  name: string;
  skill: string;
  /** Codenames and rule codes a reader must never see. */
  jargon: RegExp;
  leaks: [Leak, ...Leak[]];
}

const CHECKS: Check[] = [
  {
    name: 'isolation',
    skill: 'savant',
    jargon: /SV00|savant|singleton/i,
    leaks: [
      {
        rule: 'SV001-module-mutable-global',
        line: 1,
        body: "const seen = [];\nit('adds', () => {\n  seen.push(1);\n  expect(seen).toHaveLength(1);\n});\n",
      },
      {
        rule: 'SV002-missing-teardown',
        line: 1,
        body: `beforeAll(() => {\n  start();\n});\n${TEST}`,
      },
      {
        rule: 'SV003-shared-singleton-mutation',
        line: 2,
        body: inTest("process.env.MODE = 'x';"),
      },
      {
        rule: 'SV004-order-coupled-name',
        line: 1,
        // savant-ignore SV004 -- a fixture this file scans on purpose
        body: "it('must run before the others', () => {\n  expect(1 + 1).toBe(2);\n});\n",
      },
    ],
  },
  {
    name: 'time-dep',
    skill: 'blackhawk',
    jargon: /BH00|blackhawk|naive|wall.clock/i,
    leaks: [
      { rule: 'BH001-wall-clock', line: 2, body: inTest('seed(Date.now());') },
      {
        rule: 'BH002-real-delay',
        line: 2,
        body: inTest('await new Promise((r) => setTimeout(r, 500));'),
      },
      {
        rule: 'BH003-local-timezone',
        line: 2,
        body: inTest('show(day.toLocaleString());'),
      },
      {
        rule: 'BH004-naive-datetime-compare',
        line: 2,
        body: 'def test_due():\n    assert due() > datetime(2026, 1, 1)\n',
        file: 'test_due.py',
      },
    ],
  },
];

describe.each(CHECKS)('canary check --only $name', (c) => {
  const [first] = c.leaks;
  const cli = resolve(
    dirname(fileURLToPath(import.meta.url)),
    `../../agents/skills/claude-code/${c.skill}/scripts/cli.mjs`,
  );
  const script = (...args: string[]): string =>
    execFileSync(process.execPath, [cli, ...args], {
      cwd: root,
      encoding: 'utf-8',
    });
  const check = (...args: string[]) =>
    invokeCanary(['check', 'tests', '--only', c.name, ...args], { cwd: root });

  it.each(c.leaks)('reports $rule in plain words', async (leak) => {
    const { rule, line, body, file = 'leaky.test.ts' } = leak;
    put(`tests/${file}`, body);
    const r = await check();
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(`tests/${file}:${line}  `);
    expect(r.stdout).toMatch(/Problem: \S/);
    expect(r.stdout).toMatch(/Why it matters: \S/);
    expect(r.stdout).toMatch(/What to do: \S/);
    expect(r.stdout).not.toMatch(c.jargon);
    expect((await check('--json')).stdout).toContain(rule);
  });

  it('has words for every rule the script has', () => {
    const rules = script('--help').match(/^ {2}[A-Z]{2}\d+-\S+/gm);
    expect(rules?.map((r) => r.trim())).toEqual(c.leaks.map((l) => l.rule));
  });

  it('finds what the script finds on its own', async () => {
    c.leaks.forEach(({ body, file = 'leaky.test.ts' }, i) =>
      put(`tests/${i}/${file}`, body),
    );
    const own = JSON.parse(script('tests', '--json')) as {
      findings: { file: string; line: number; rule_id: string }[];
      summary: { files_scanned: number };
    };
    const { findings, detectors } = JSON.parse(
      (await check('--json')).stdout,
    ) as {
      findings: { file: string; line: number; rule: string }[];
      detectors: { checked: number; unit: string }[];
    };
    expect(own.findings).toHaveLength(4);
    expect(findings.map((f) => [f.file, f.line, f.rule])).toEqual(
      own.findings.map((f) => [f.file, f.line, f.rule_id]),
    );
    expect(detectors).toMatchObject([
      { checked: own.summary.files_scanned, unit: 'test file' },
    ]);
  });

  it('counts files, not tests, on a clean suite', async () => {
    put('tests/a.test.ts', TEST + TEST);
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('No new findings in 1 test file.');
  });

  it('exits 3 when it read no test file', async () => {
    put('tests/readme.md', 'nothing\n');
    const r = await check();
    expect(r.code).toBe(3);
    expect(r.stdout).toContain(`${c.name} checked no test files`);
  });

  it('names a nested git checkout it did not scan', async () => {
    put('tests/a.test.ts', TEST);
    put('tests/vendored/.git', 'gitdir: elsewhere\n');
    put('tests/vendored/leaky.test.ts', first.body);
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Not scanned: 1 git checkout inside tests.');
  });

  it('passes what a baseline the script wrote holds', async () => {
    put('tests/leaky.test.ts', first.body);
    script('tests', '--update-baseline', 'known.json', '--allow-growth');
    const held = await check('--baseline', 'known.json');
    expect(held.code).toBe(0);
    expect(held.stdout).toContain('1 finding already in a baseline');
    put('tests/more.test.ts', first.body);
    expect((await check('--baseline', 'known.json')).code).toBe(1);
  });

  it('runs by default, next to vacuity, and still counts tests', async () => {
    put('tests/a.test.ts', TEST + TEST);
    const all = () => invokeCanary(['check', 'tests'], { cwd: root });
    expect((await all()).stdout).toContain('No new findings in 2 tests.');
    put('tests/leaky.test.ts', first.body);
    expect((await all()).code).toBe(1);
  });

  it('ignores a copy of the script in the repo it scans', async () => {
    put('tests/leaky.test.ts', first.body);
    put(
      `agents/skills/claude-code/${c.skill}/scripts/cli.mjs`,
      "console.log('{}');\n",
    );
    expect((await check()).code).toBe(1);
  });
});

describe('a script that gives no usable answer', () => {
  const RULE = 'XX001-known';
  const scan = {
    name: 'some-check',
    skill: 'unused',
    words: new Map([[RULE, { problem: 'p', why: 'w', fix: 'f' }]]),
  };
  const finding = (over: object, unreadable: string[] = []) =>
    JSON.stringify({
      schema_version: 1,
      findings: [
        {
          file: '/a.test.ts',
          line: 1,
          rule_id: RULE,
          snippet: 'x',
          ...over,
        },
      ],
      summary: {
        files_scanned: 1,
        skipped_nested_repos: [],
        unreadable_files: unreadable,
      },
    });
  const print = (out: string) => `console.log(${JSON.stringify(out)});\n`;

  it.each([
    ['crashes', "throw new Error('boom');\n", 'boom'],
    [
      'exits non-zero after printing',
      `${print(finding({}))}process.exitCode = 1;\n`,
      'exit code 1',
    ],
    ['prints nothing', '', 'JSON'],
    ['prints cut-off JSON', print('{"findings": ['), 'JSON'],
    ['prints null', print('null'), 'format'],
    [
      'prints another format version',
      print(finding({}).replace(':1,', ':2,')),
      'format',
    ],
    [
      'prints a finding with no line',
      print(finding({ line: undefined })),
      'format',
    ],
    [
      'reports a rule it has no words for',
      print(finding({ rule_id: 'XX999-new' })),
      'XX999-new',
    ],
    ['could not read a file', print(finding({}, ['/b.test.ts'])), '/b.test.ts'],
    ['never ends', 'setInterval(() => {}, 1000);\n', 'longer than'],
  ])('exits 3 and says so when it %s', (_why, body, says) => {
    const cli = put('fake.mjs', body);
    const timeout = body.startsWith('setInterval') ? 300 : 30_000;
    const report = runCheck({
      path: root,
      cwd: root,
      detectors: [scriptDetector(scan, cli, timeout)],
      baselines: [],
      base: undefined,
    });
    expect(exitCodeOf(report)).toBe(3);
    const out = renderCheck(report);
    expect(out).toContain('some-check did not finish');
    expect(out).toContain(says);
    expect(out).not.toContain('No new findings');
  });

  it('says so when the script is not there', () => {
    expect(() =>
      scriptDetector(scan, join(root, 'gone.mjs')).run(root, null),
    ).toThrow();
  });
});
