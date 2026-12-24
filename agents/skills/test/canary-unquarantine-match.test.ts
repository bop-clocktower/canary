// Which cases of the trial run belong to a lifted test (#2084). A marker is
// released only on evidence that is certainly its own.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/unquarantine/scripts/cli.mjs';
import { spawnRunner } from '../claude-code/unquarantine/scripts/exec.mjs';
import { readManifest } from '../claude-code/unquarantine/scripts/lift.mjs';

import { judge, twinsOf } from '../claude-code/unquarantine/scripts/match.mjs';
import { pyDeclarations } from '../claude-code/unquarantine/scripts/python.mjs';
import {
  renderVerdict,
  verdictDoc,
} from '../claude-code/unquarantine/scripts/report.mjs';
import {
  junitCases,
  readCases,
} from '../claude-code/unquarantine/scripts/results.mjs';
import { planTrial } from '../claude-code/unquarantine/scripts/trial.mjs';

const FILE = 'tests/test_orders.py';
const tmps: string[] = [];
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'unq-match-'));
  tmps.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const none = { tail: '', nested: [] };

type C = [classname: string, name: string, body?: string, file?: string];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
/** One document of cases, as pytest writes them. */
const run = (...cases: C[]) =>
  junitCases(
    `<testsuite>${cases
      .map(
        ([cls, name, body = '', file]) =>
          `<testcase classname="${cls}" name="${esc(name)}"${file ? ` file="${file}"` : ''}>${body}</testcase>`,
      )
      .join('')}</testsuite>`,
  );
const FAIL = '<failure message="m"/>';
const SKIP = '<skipped/>';
const M = 'tests.test_orders';

const row = (test: string, over = {}) => ({
  test,
  file: FILE,
  within: [] as string[],
  twins: none,
  ...over,
});
const judged = (r: object, cases: Parameters<typeof judge>[1]) =>
  judge(r as Parameters<typeof judge>[0], cases);

describe('pytest cases with no file attribute', () => {
  it.each([
    ['a function', row('test_a'), [M, 'test_a']],
    [
      'a method',
      row('test_a', { within: ['TestR'] }),
      [`${M}.TestR`, 'test_a'],
    ],
    [
      'a method of a nested class',
      row('test_a', { within: ['TestR', 'TestDeep'] }),
      [`${M}.TestR.TestDeep`, 'test_a'],
    ],
  ])('finds %s', (_, r, c) => {
    expect(judged(r, run(c as C))).toEqual({ outcome: 'pass', cases: 1 });
    expect(judged(r, run([c[0], c[1], FAIL] as C)).outcome).toBe('fail');
  });

  it('reads the same method when the report does name the file', () => {
    const r = row('test_a', { within: ['TestR'] });
    expect(judged(r, run([`${M}.TestR`, 'test_a', '', FILE])).outcome).toBe(
      'pass',
    );
  });

  it("does not take another class's method, or the module's, for it", () => {
    const r = row('test_a', { within: ['TestR'] });
    for (const cls of [`${M}.TestOther`, M, `${M}.TestR.TestDeep`])
      expect(judged(r, run([cls, 'test_a']))).toEqual({
        outcome: 'missing',
        cases: 0,
      });
  });

  it("passes on its own class although another class's same name failed", () => {
    const r = row('test_a', { within: ['TestR'] });
    const cases = run([`${M}.TestR`, 'test_a'], [`${M}.TestB`, 'test_a', FAIL]);
    expect(judged(r, cases)).toEqual({ outcome: 'pass', cases: 1 });
  });

  it("abstains while another class's same name is still skipped", () => {
    // Both could be behind the one ledger row a pass would drop.
    const r = row('test_a', { within: ['TestR'] });
    const cases = run([`${M}.TestR`, 'test_a'], [`${M}.TestB`, 'test_a', SKIP]);
    expect(judged(r, cases)).toEqual({
      outcome: 'missing',
      cases: 0,
      why: expect.stringContaining('another class of the file'),
    });
  });

  it("still counts another class's failure when its own case never ran", () => {
    const r = row('test_a', { within: ['TestR'] });
    expect(judged(r, run([`${M}.TestB`, 'test_a', FAIL])).outcome).toBe('fail');
  });

  it('abstains, saying why, when an older trial recorded no class', () => {
    const r = row('test_a', { within: undefined });
    expect(judged(r, run([`${M}.TestR`, 'test_a']))).toEqual({
      outcome: 'missing',
      cases: 0,
      why: expect.stringContaining('did not record which class'),
    });
    expect(judged(r, run([M, 'test_a'])).outcome).toBe('pass');
  });
});

it('reads a function when the report names the file', () => {
  const cases = run([M, 'test_b', '', FILE]);
  expect(judged(row('test_b'), cases).outcome).toBe('pass');
});

describe('a parametrized test', () => {
  const r = row('test_total');
  it('passes only when every case passed', () => {
    const ok: C[] = [
      [M, 'test_total[1-EUR]'],
      [M, 'test_total[x::y.z]'],
    ];
    expect(judged(r, run(...ok))).toEqual({ outcome: 'pass', cases: 2 });
    expect(judged(r, run(...ok, [M, 'test_total[3]', FAIL])).outcome).toBe(
      'fail',
    );
    expect(judged(r, run(...ok, [M, 'test_total[3]', SKIP])).outcome).toBe(
      'skipped',
    );
  });

  it('never takes a longer test name for a case of it', () => {
    for (const name of [
      'test_total_tax[1]',
      'test_total_tax',
      'test_total[1]x',
    ])
      expect(judged(r, run([M, name]))).toEqual({
        outcome: 'missing',
        cases: 0,
      });
  });
});

describe('a test the report holds twice', () => {
  it('is a retry, not a pass (pytest-rerunfailures)', () => {
    const r = row('test_a');
    expect(judged(r, run([M, 'test_a'], [M, 'test_a'])).outcome).toBe('flaky');
  });

  it('is two passes when they are in two suites, as in a merged matrix', () => {
    const one = `<testsuite><testcase classname="${M}" name="test_a"/></testsuite>`;
    const cases = junitCases(`<testsuites>${one}${one}</testsuites>`);
    expect(judged(row('test_a'), cases)).toEqual({ outcome: 'pass', cases: 2 });
  });
});

describe('two source files that could match', () => {
  const why = expect.stringContaining('another test file also matches');
  const abstains = { outcome: 'missing', cases: 0, why };
  const twin = (file: string, ...others: string[]) =>
    twinsOf(file, [file, ...others]);

  it('takes a shortened path that only one file ends in', () => {
    const file = 'api/tests/test_orders.py';
    const r = row('test_a', { file, twins: twin(file, 'web/tests/test_x.py') });
    expect(judged(r, run([M, 'test_a'])).outcome).toBe('pass');
  });

  it('abstains on a shortened path two files end in', () => {
    const file = 'api/tests/test_orders.py';
    const r = row('test_a', {
      file,
      twins: twin(file, 'web/tests/test_orders.py'),
    });
    expect(judged(r, run([M, 'test_a']))).toEqual(abstains);
    expect(judged(r, run(['test_orders', 'test_a']))).toEqual(abstains);
    expect(judged(r, run([`api.${M}`, 'test_a'])).outcome).toBe('pass');
  });

  it("abstains on the exact path when a deeper file's run could write it", () => {
    const r = row('test_a', { twins: twin(FILE, `api/${FILE}`) });
    expect(judged(r, run([M, 'test_a']))).toEqual(abstains);
    // The same report names the deeper file in full, so the short one is ours.
    const both = run([M, 'test_a'], [`api.${M}`, 'test_b']);
    expect(judged(r, both).outcome).toBe('pass');
    const inClass = run([M, 'test_a'], [`api.${M}.TestR`, 'test_b']);
    expect(judged(r, inClass).outcome).toBe('pass');
    // Another report naming it says nothing about this one.
    const apart = both.map((c, doc) => ({ ...c, doc }));
    expect(judged(r, apart)).toEqual(abstains);
  });

  it('abstains on a longer path that a second file also ends', () => {
    const r = row('test_a', {
      file: `api/${FILE}`,
      twins: twin(`api/${FILE}`, FILE),
    });
    expect(judged(r, run([`app.api.${M}`, 'test_a']))).toEqual(abstains);
  });

  it('does not let a sure pass hide a doubtful failure', () => {
    const file = 'api/tests/test_orders.py';
    const r = row('test_a', {
      file,
      twins: twin(file, 'web/tests/test_orders.py'),
    });
    const sure: C = [`api.${M}`, 'test_a'];
    expect(judged(r, run(sure, [M, 'test_a', FAIL]))).toEqual(abstains);
    expect(judged(r, run(sure, [M, 'test_a'])).outcome).toBe('pass');
  });

  it('reads Playwright files the same way, as paths', () => {
    const file = 'apps/a/cart.spec.ts';
    const pw = (f: string) => [
      { file: f, titlePath: ['adds item'], outcome: 'pass', doc: 0 },
    ];
    const r = { test: 'adds item', file };
    const two = { ...r, twins: twin(file, 'apps/b/cart.spec.ts') };
    expect(judge(two, pw('cart.spec.ts'))).toEqual(abstains);
    expect(judge(two, pw('a/cart.spec.ts')).outcome).toBe('pass');
    // `old.cart.spec.ts` is another file, not a longer path to this one.
    const dotted = { test: 'adds item', file: 'old.cart.spec.ts', twins: none };
    expect(judge(dotted, pw('cart.spec.ts'))).toEqual({
      outcome: 'missing',
      cases: 0,
    });
  });

  it('abstains on a shortened path when an older trial recorded no twins', () => {
    const r = row('test_a', { file: `api/${FILE}`, twins: undefined });
    expect(judged(r, run([M, 'test_a'])).why).toContain('open a new trial');
    expect(judged(r, run([`api.${M}`, 'test_a'])).outcome).toBe('pass');
  });
});

it('keeps two result documents apart', () => {
  const dir = mkTmp();
  const xml = `<testsuite><testcase classname="${M}" name="test_a"/></testsuite>`;
  for (const f of ['a.xml', 'b.xml']) fs.writeFileSync(path.join(dir, f), xml);
  const { cases } = readCases(dir);
  expect(cases.map((c) => [c.doc, c.repeated])).toEqual([
    [0, false],
    [1, false],
  ]);
});

describe('what the trial records', () => {
  const SRC = [
    'import pytest',
    'class TestR:',
    '    class TestDeep:',
    '        @pytest.mark.skip(reason="x")',
    '        def test_a(self): pass',
    '    def test_b(self): pass',
    'def test_c(): pass',
    '',
  ].join('\n');

  it('names the classes a method is in, outermost first', () => {
    expect(pyDeclarations(SRC).map((d) => [d.title, d.within])).toEqual([
      ['test_a', ['TestR', 'TestDeep']],
      ['test_b', ['TestR']],
      ['test_c', []],
    ]);
  });

  it('records which other test files a report could mean', () => {
    const repo = mkTmp();
    for (const dir of ['tests', 'api/tests']) {
      fs.mkdirSync(path.join(repo, dir), { recursive: true });
      fs.writeFileSync(path.join(repo, dir, 'test_orders.py'), SRC);
    }
    const lift = {
      test: 'test_a',
      file: FILE,
      class: 'candidate',
      marker: 'pytest.mark.skip',
      markerLine: 4,
      within: ['TestR', 'TestDeep'],
      ledgerRows: [],
    };
    const { lifts } = planTrial(repo, [lift], []);
    expect(lifts[0].twins).toEqual({
      tail: 'tests.test_orders',
      nested: ['api.tests.test_orders'],
    });
  });

  it('prints the reason in the text and the JSON verdict', () => {
    const why = 'the run names its file only as "x"';
    const plan = {
      judged: [{ test: 't', file: FILE, outcome: 'missing', cases: 0, why }],
      documents: 1,
      cases: 1,
    };
    const doc = verdictDoc({ pr: 7 }, plan, []);
    expect(doc.tests[0].why).toBe(`not certain: ${why}`);
    expect(doc.abstained).toBe(true);
    expect(renderVerdict(doc)).toContain(
      `not certain: ${why}: marker restored, nothing else changed`,
    );
  });
});

describe('trial, then verdict, on a pytest suite', () => {
  const SRC = [
    'import pytest',
    'class TestA:',
    '    def test_same(self): pass',
    'class TestB:',
    '    @pytest.mark.skip(reason="x")',
    '    def test_same(self): pass',
    '',
  ].join('\n');

  it('judges the lifted method by its own class, end to end', () => {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    for (const who of ['AUTHOR', 'COMMITTER']) {
      vi.stubEnv(`GIT_${who}_NAME`, 'Ada Lovelace');
      vi.stubEnv(`GIT_${who}_EMAIL`, 'ada@example.com');
    }
    const root = mkTmp();
    const repo = path.join(root, 'suite');
    const git = (...args: string[]) =>
      expect(spawnSync('git', args, { encoding: 'utf8' })).toMatchObject({
        status: 0,
      });
    const write = (rel: string, text: string) => {
      const p = path.join(repo, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
      return p;
    };
    write(FILE, SRC);
    write(
      '.canary/quarantine.json',
      JSON.stringify({
        schema_version: 1,
        entries: [
          {
            test: 'test_same',
            file: FILE,
            kind: 'skipped',
            marker: 'pytest.mark.skip',
            issue: 'https://github.com/example-org/shop/issues/7',
          },
        ],
      }),
    );
    git('init', '-q', '--bare', '-b', 'main', path.join(root, 'origin.git'));
    git('init', '-q', '-b', 'main', repo);
    git('-C', repo, 'add', '-A');
    git('-C', repo, 'commit', '-q', '-m', 'suite');
    git('-C', repo, 'remote', 'add', 'origin', path.join(root, 'origin.git'));

    let body = '';
    const out = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const runner = (cmd: string, args: string[], o = {}) => {
      if (cmd === 'git') return spawnRunner(cmd, args, o);
      const reply = (stdout: string) => ({
        status: 0,
        stdout,
        stderr: '',
        error: '',
      });
      if (args[1] === 'create') {
        body = args[args.indexOf('--body') + 1];
        return reply('https://github.com/example-org/shop/pull/9');
      }
      if (args[1] === 'view')
        return reply(
          JSON.stringify({
            body,
            headRefName: 'trial',
            headRefOid: 'a'.repeat(40),
            isCrossRepository: false,
            url: 'https://github.com/example-org/shop/pull/9',
          }),
        );
      return { status: 1, stdout: '', stderr: 'offline', error: '' };
    };
    const cli = (...argv: string[]) =>
      main([...argv, '--repo', repo], { run: runner, env: {} });

    expect(cli('trial', '--yes', '--include-abstained')).toBe(0);
    const [lift] = readManifest(body).lifts;
    expect([lift.within, lift.twins]).toEqual([
      ['TestB'],
      { tail: '', nested: [] },
    ]);

    const verdictOn = (failing: string) => {
      const results = write(
        'junit.xml',
        `<testsuite>${['TestA', 'TestB']
          .map(
            (c) =>
              `<testcase classname="${M}.${c}" name="test_same">${c === failing ? FAIL : ''}</testcase>`,
          )
          .join('')}</testsuite>`,
      );
      out.mockClear();
      expect(cli('verdict', '--pr', '9', '--results', results, '--json')).toBe(
        0,
      );
      return JSON.parse(String(out.mock.calls[0][0])).tests[0].outcome;
    };
    expect(verdictOn('TestA')).toBe('pass');
    expect(verdictOn('TestB')).toBe('fail');
  });
});
