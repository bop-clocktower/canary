/**
 * The `canary` CLI's own lines hold no CI runner command (#2079).
 *
 * `text()` and `block()` are what every command wraps repository text in, and
 * ADR 0051's `plain` keeps `::` and `##[`. Each case plants such a value where
 * a real command prints it, as text and as `--json`, and reads the output the
 * way the two runners do: GitHub Actions takes `::x::` at the start of a line
 * and `##[x]` anywhere in one, Azure Pipelines `##vso[x]` anywhere.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { HealChange, HealResult } from '../src/core/pattern-healer.js';
import { crashReport } from '../src/cli-common.js';
import { trimStoreToNewest } from '../src/history/retention/trim.js';
import { configWarning } from '../src/guardian/safe-text.js';
import { degradationAnnotation } from '../src/guardian/pr-comment.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

/** Values that open with a command, once `plain` has run for the last two. */
const LEADS = [
  ':::error::PWN',
  '##[error]PWN',
  '##vso[task.complete result=Failed]PWN',
  ':\u200b:error::PWN',
  '#\u001b[0m#vso[a.b]PWN',
];

/** guardian's own annotations: an unchecked script, no coverage report. */
const OWN =
  /^::(?:notice title=Guardian abstained on unverified code|warning)::(?:guardian: abstained|coverage )/;

const commands = (out: string) =>
  out
    .split(/\r\n|\r|\n/)
    .filter((l) => /##\[|##vso/.test(l) || (/^\s*::/.test(l) && !OWN.test(l)));

let dir: string;
beforeEach(() => {
  dir = mkTmp();
});
afterEach(() => rmTmp(dir));

/** Write `rel` under the temp dir and return it. */
function put(rel: string, body: string): string {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return rel;
}

const testFile = (lead: string) =>
  put(
    `t/${lead}.test.ts`,
    `test(${JSON.stringify(lead)}, async () => {\n` +
      `  await page.waitForTimeout(500); ${lead}\n});\n`,
  );

const junit = (lead: string) => {
  // XML 1.0 cannot hold an ESC, so the report carries it as text would.
  const v = lead.replace(/\u001b\[0m/, '');
  return put(
    'r.xml',
    `<testsuites><testsuite name="${v}" tests="1" failures="1">` +
      `<testcase name="${v}" classname="${v}" time="1">` +
      `<failure message="${v}">${v}</failure></testcase></testsuite></testsuites>`,
  );
};

const diff = (lead: string, ext = 'ts') =>
  put(
    'pr.diff',
    [
      `diff --git a/src/a.ts b/src/${lead}.${ext}`,
      'new file mode 100644',
      '--- /dev/null',
      `+++ b/src/${lead}.${ext}`,
      '@@ -0,0 +1 @@',
      '+export const a = () => 1;',
      '',
    ].join('\n'),
  );

type Case = [name: string, argv: (lead: string) => string[]];

const WITH_JSON: Case[] = [
  ['review-test', (v) => ['review-test', testFile(v)]],
  ['flake-check', (v) => ['flake-check', testFile(v)]],
  ['heal-test', (v) => ['heal-test', testFile(v), '--dry-run']],
  ['order', (v) => ['order', '--suite', v, `${v}.test.ts`]],
  [
    'history record',
    (v) => [
      ...['history', 'record', junit(v), '--suite', v, '--run-id', v],
      ...['--repo', 'o/r', '--branch', v, '--commit', 'abc1234', '--dry-run'],
    ],
  ],
];

const TEXT_ONLY: Case[] = [
  [
    'skills list',
    (v) => {
      const head = `---\nname: ${JSON.stringify(v)}\ndescription: ${JSON.stringify(v)}\n---\n`;
      put('.canary/skills/x/SKILL.md', `${head}\nbody\n`);
      return ['skills', 'list', '--verbose'];
    },
  ],
  ['guardian pr-check', (v) => ['guardian', 'pr-check', '--diff', diff(v)]],
  [
    'guardian pr-check, abstaining on a script',
    (v) => ['guardian', 'pr-check', '--diff', diff(v, 'sh')],
  ],
  [
    'a missing report',
    (v) => ['history', 'record', `${v}.xml`, '--suite', 'unit'],
  ],
];

describe('a command holds no runner command', () => {
  describe.each([...WITH_JSON, ...TEXT_ONLY])('%s', (_name, argv) => {
    it.each(LEADS)('as text, with %j planted', async (lead) => {
      const r = await invokeCanary(argv(lead), { cwd: dir });
      const all = r.stdout + r.stderr;
      expect(all).toContain('PWN');
      expect(commands(all)).toEqual([]);
    });
  });

  describe.each(WITH_JSON)('%s --json', (_name, argv) => {
    it.each(LEADS)('with %j planted, and the values parse back', async (v) => {
      const r = await invokeCanary([...argv(v), '--json'], { cwd: dir });
      expect(commands(r.stdout + r.stderr)).toEqual([]);
      const held = JSON.stringify(JSON.parse(r.stdout));
      const asHeld = JSON.stringify(v).slice(1, -1);
      const plainXml = asHeld.replace('\\u001b[0m', '');
      expect(held.includes(asHeld) || held.includes(plainXml)).toBe(true);
    });
  });

  // Commander words these itself, so they never pass a `deps` sink.
  describe.each([
    ['the program', (v: string) => ['no-such-command', v]],
    ['a command', (v: string) => ['review-test', 'a', v]],
    ['a nested command', (v: string) => ['history', 'record', 'a', v]],
    ['guardian', (v: string) => ['guardian', 'pr-check', `--${v}`]],
  ])('a usage error of %s', (_name, argv) => {
    it.each(LEADS)('with %j planted', async (lead) => {
      const err = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true);
      const { code } = await invokeCanary(argv(lead), { cwd: dir });
      const said = err.mock.calls.map((c) => String(c[0])).join('');
      err.mockRestore();
      expect(code).toBe(2);
      expect(said).toMatch(/^error: .+\n/);
      expect(commands(said)).toEqual([]);
    });
  });
});

describe('values the commands above do not reach', () => {
  it.each(LEADS)('heal-test source lines hold no %j', async (lead) => {
    const healed = new HealResult('t.py');
    healed.changes.push(new HealChange(2, 'HEAL-001', lead, lead, 'desc'));
    const makeHealer = () => ({ heal: () => healed }) as never;
    put('t.py', '');
    const r = await invokeCanary(['heal-test', 't.py', '--dry-run'], {
      cwd: dir,
      deps: { makeHealer },
    });
    expect(r.stdout.match(/PWN/g)).toHaveLength(2);
    expect(commands(r.stdout)).toEqual([]);
  });

  // Not the colour lead: a runner's colour is kept, so its bytes never join.
  const UNCOLOURED = LEADS.filter((lead) => !lead.includes('\u001b'));
  it.each(UNCOLOURED)(
    'a test runner run by `canary run` prints no %j',
    async (v) => {
      put('test_a.py', '');
      const makeExecutor = () =>
        ({ execute: () => [1, `out\n${v}\n`, `err\n${v}\n`] }) as never;
      const r = await invokeCanary(['run', 'test_a.py', 'pytest'], {
        cwd: dir,
        deps: { makeExecutor },
      });
      expect(r.stdout).toContain('PWN');
      expect(r.stderr).toContain('PWN');
      expect(commands(r.stdout + r.stderr)).toEqual([]);
    },
  );

  it.each(LEADS)('company-knowledge notes hold no %j', async (lead) => {
    put('.canary/company.json', JSON.stringify({ notes: `n ${lead}` }));
    const r = await invokeCanary(['company-knowledge', 'show'], { cwd: dir });
    expect(r.stdout).toContain('PWN');
    expect(commands(r.stdout)).toEqual([]);
  });

  it.each(LEADS)('a guardian config warning holds no %j', (lead) => {
    expect(configWarning(lead)).toContain('PWN');
    expect(commands(configWarning(lead))).toEqual([]);
  });

  it('a degradation annotation is one command, with no other inside', () => {
    const out = degradationAnnotation('a\n::error::b ##vso[c.d] ##[e] F::g');
    expect(out).toBe('::warning::a%0A::error::b ## vso[c.d] ## [e] F::g');
  });
});

describe('a crash, which bin/canary.js prints through crashReport', () => {
  const caught = (fn: () => unknown): unknown => {
    try {
      fn();
    } catch (e) {
      return e;
    }
    throw new Error('nothing was thrown');
  };

  it('a parse error that quotes the file', () => {
    put('h.jsonl', '{"a": ##[error]PWN}\n');
    const e = caught(() => trimStoreToNewest(join(dir, 'h.jsonl'), 1));
    expect(String(e)).toContain('##[error]');
    expect(crashReport(e)).toContain('[error]');
    expect(commands(crashReport(e))).toEqual([]);
  });

  it('a system error whose path holds a line break', () => {
    const path = `x\n::error::PWN ##vso[task.complete]\u001b[2J`;
    const e = Object.assign(new Error(`EACCES: mkdtemp '${path}'`), { path });
    const out = crashReport(e);
    expect(out).toContain('PWN');
    expect(commands(out)).toEqual([]);
    expect(out).not.toContain('\u001b');
  });

  it('keeps an ordinary stack as Node prints it', () => {
    const e = new Error('boom');
    expect(crashReport(e)).toBe(e.stack);
  });
});
