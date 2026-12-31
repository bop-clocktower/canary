/**
 * The `isolation` check (proof-first slice 3): it starts the order-dependence
 * script that ships with canary, and an answer it can't read is never a pass.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isolation, isolationFrom } from '../src/check/isolation.js';
import { renderCheck } from '../src/check/render.js';
import { exitCodeOf, runCheck } from '../src/check/run.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const SCRIPT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../agents/skills/claude-code/savant/scripts/cli.mjs',
);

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

const script = (...args: string[]): string =>
  execFileSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: 'utf-8',
  });
const check = (...args: string[]) =>
  invokeCanary(['check', 'tests', '--only', 'isolation', ...args], {
    cwd: root,
  });

const TEST = "it('adds', () => {\n  expect(1 + 1).toBe(2);\n});\n";
/** One file per rule, each with exactly one finding. */
const LEAKS: [rule: string, line: number, body: string][] = [
  [
    'SV001-module-mutable-global',
    1,
    "const seen = [];\nit('adds', () => {\n  seen.push(1);\n  expect(seen).toHaveLength(1);\n});\n",
  ],
  ['SV002-missing-teardown', 1, `beforeAll(() => {\n  start();\n});\n${TEST}`],
  [
    'SV003-shared-singleton-mutation',
    2,
    "it('adds', () => {\n  process.env.MODE = 'x';\n  expect(run()).toBe(2);\n});\n",
  ],
  [
    'SV004-order-coupled-name',
    1,
    // savant-ignore SV004 -- a fixture this file scans on purpose
    "it('must run before the others', () => {\n  expect(1 + 1).toBe(2);\n});\n",
  ],
];
const leaky = (): string => put('tests/leaky.test.ts', LEAKS[0]![2]);

describe('canary check --only isolation', () => {
  it.each(LEAKS)('reports %s in plain words', async (rule, line, body) => {
    put('tests/leaky.test.ts', body);
    const r = await check();
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(`tests/leaky.test.ts:${line}  `);
    expect(r.stdout).toMatch(/Problem: \S/);
    expect(r.stdout).toMatch(/Why it matters: \S/);
    expect(r.stdout).toMatch(/What to do: \S/);
    expect(r.stdout).not.toMatch(/SV00|savant|singleton/i);
    expect((await check('--json')).stdout).toContain(rule);
  });

  it('has words for every rule the script has', () => {
    const rules = script('--help').match(/^ {2}SV\d+\S+/gm);
    expect(rules?.map((r) => r.trim())).toEqual(LEAKS.map(([rule]) => rule));
  });

  it('finds what the script finds on its own', async () => {
    LEAKS.forEach(([, , body], i) => put(`tests/l${i}.test.ts`, body));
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
    expect(r.stdout).toContain('isolation checked no test files');
  });

  it('names a nested git checkout it did not scan', async () => {
    put('tests/a.test.ts', TEST);
    put('tests/vendored/.git', 'gitdir: elsewhere\n');
    put('tests/vendored/leaky.test.ts', LEAKS[0]![2]);
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Not scanned: 1 git checkout inside tests.');
  });

  it('passes what a baseline the script wrote holds', async () => {
    leaky();
    script('tests', '--update-baseline', 'known.json', '--allow-growth');
    const held = await check('--baseline', 'known.json');
    expect(held.code).toBe(0);
    expect(held.stdout).toContain('1 finding already in a baseline');
    put('tests/more.test.ts', LEAKS[0]![2]);
    expect((await check('--baseline', 'known.json')).code).toBe(1);
  });
});

it('runs by default, next to vacuity, and still counts tests', async () => {
  put('tests/a.test.ts', TEST + TEST);
  const clean = await invokeCanary(['check', 'tests'], { cwd: root });
  expect(clean.stdout).toContain('No new findings in 2 tests.');
  leaky();
  expect((await invokeCanary(['check', 'tests'], { cwd: root })).code).toBe(1);
});

it('ignores a copy of the script in the repo it scans', async () => {
  leaky();
  put(
    'agents/skills/claude-code/savant/scripts/cli.mjs',
    "console.log('{}');\n",
  );
  expect((await check()).code).toBe(1);
});

describe('a script that gives no usable answer', () => {
  const finding = (over: object, unreadable: string[] = []) =>
    JSON.stringify({
      schema_version: 1,
      findings: [
        {
          file: '/a.test.ts',
          line: 1,
          rule_id: 'SV001-module-mutable-global',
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
      print(finding({ rule_id: 'SV999-new' })),
      'SV999-new',
    ],
    ['could not read a file', print(finding({}, ['/b.test.ts'])), '/b.test.ts'],
    ['never ends', 'setInterval(() => {}, 1000);\n', 'longer than'],
  ])('exits 3 and says so when it %s', (_why, body, says) => {
    const cli = put('fake.mjs', body);
    const timeout = body.startsWith('setInterval') ? 300 : 30_000;
    const report = runCheck({
      path: root,
      cwd: root,
      detectors: [isolationFrom(cli, timeout)],
      baselines: [],
      base: undefined,
    });
    expect(exitCodeOf(report)).toBe(3);
    const out = renderCheck(report);
    expect(out).toContain('isolation did not finish');
    expect(out).toContain(says);
    expect(out).not.toContain('No new findings');
  });

  it('says so when the script is not there', () => {
    expect(() => isolationFrom(join(root, 'gone.mjs')).run(root)).toThrow();
  });
});

it('owns the baselines the script writes', () => {
  expect(isolation.baselineTool).toBe('canary-savant');
});
