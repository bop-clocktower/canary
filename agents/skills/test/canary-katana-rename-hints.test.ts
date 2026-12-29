// #1528: a removed test that looks retitled gets a hint, in text and in
// `--json`. It is only a hint: the removal, the alarm, the exit code and the
// ledger are what they were without it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';

const TS = 'src/earnings/__tests__/flow.test.ts';
const PY = 'tests/test_flow.py';
const AREA = 'src/earnings/gatekeeper.ts';
const NOW = { now: () => new Date('2026-07-21T00:00:00Z') };

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** A repo whose `file` went from `before` to `after`, and the diff of that. */
function change(file: string, before: string, after: string, to = file) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-hint-'));
  tmps.push(tmp);
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: tmp, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), text);
  };
  git('init', '-q');
  write(file, before);
  git('add', '-A');
  const tree = git('write-tree').trim();
  fs.rmSync(path.join(tmp, file));
  write(to, after);
  git('add', '-A');
  return { tmp, diff: git('diff', '--cached', '-M', tree) };
}

function run({ tmp, diff }: { tmp: string; diff: string }, ...flags: string[]) {
  const map = path.join(tmp, 'areas.json');
  const areas = [{ path: AREA, risk_score: 0.9 }];
  const generated = '2026-07-20T00:00:00Z';
  fs.writeFileSync(map, JSON.stringify({ generated, areas }));
  const patch = path.join(tmp, 'd.patch');
  fs.writeFileSync(patch, diff);
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s) => void out.push(String(s)));
  const args = ['--repo', tmp, '--diff-file', patch, '--strict', ...flags];
  const code = main([...args, '--critical-areas', map], NOW);
  vi.restoreAllMocks();
  const ledger = path.join(tmp, '.canary', 'quarantine.json');
  return { code, text: out.join('\n'), ledger };
}
const captured = (c: { tmp: string; diff: string }) =>
  JSON.parse(run(c, '--json').text).captured;
/** `[old, hint]` for every removal; the hint is undefined when there is none. */
const hints = (...args: Parameters<typeof change>) =>
  captured(change(...args)).map(
    (d: { name: string; possible_rename?: string }) => [
      d.name,
      d.possible_rename,
    ],
  );

const STEPS = Array.from({ length: 8 }, (_, i) => `    step(${i});`).join('\n');
const test = (title: string, last = 'expect(total()).toBe(9);') =>
  `  it('${title}', async () => {\n${STEPS}\n\n    ${last}\n  });\n`;
const suite = (...tests: string[]) =>
  `import { step } from './steps';\n\ndescribe('cart', () => {\n${tests.join('\n')}});\n`;
const KEEP = test('keeps', 'expect(kept()).toBe(1);');
const def = (name: string, last = 'assert total() == 9') =>
  `def ${name}(cart):\n    step(1)\n    step(2)\n    step(3)\n    step(4)\n\n    ${last}\n`;

describe('a removed test whose body came back under another title', () => {
  it('JS/TS and Python: a plain retitle', () => {
    expect(
      hints(TS, suite(test('adds'), KEEP), suite(test('sums'), KEEP)),
    ).toEqual([['adds', 'sums']]);
    const py = (name: string) => `${def(name)}\n\n${def('test_z', 'pass')}`;
    expect(hints(PY, py('test_adds'), py('test_sums'))).toEqual([
      ['test_adds', 'test_sums'],
    ]);
  });

  it('beside other edits, moved, indented, or skipped: it is only a hint', () => {
    const before = suite(
      test('adds'),
      KEEP,
      test('gone', 'expect(1).toBe(1);'),
    );
    const edited = KEEP.replace('step(3)', 'step(33)');
    const fresh = test('new', 'expect(fresh()).toBe(1);');
    const after = suite(edited, fresh, test('sums')).replace('steps', 'fakes');
    expect(hints(TS, before, after)).toEqual([
      ['adds', 'sums'],
      ['gone', undefined],
    ]);
    const nested = test('sums').replace(/^(?=.)/gm, '  ');
    const inner = suite(`  describe('x', () => {\n${nested}  });\n`);
    expect(hints(TS, suite(test('adds')), inner)).toEqual([['adds', 'sums']]);
    const skipped = suite(test('sums').replace('it(', 'it.skip('));
    expect(hints(TS, suite(test('adds')), skipped)).toEqual([
      ['adds', 'sums'],
      ['sums', undefined],
    ]);
  });

  it('CRLF, one-line tests, and a file the diff renamed', () => {
    const crlf = (s: string) => s.replace(/\n/g, '\r\n');
    const [a, z] = [suite(test('adds'), KEEP), suite(test('sums'), KEEP)];
    expect(hints(TS, a, crlf(z))).toEqual([['adds', 'sums']]);
    const line = (t: string) =>
      `it('${t}', () => go(1));\nit('b', () => go(2));\n`;
    expect(hints(TS, line('adds'), line('sums'))).toEqual([['adds', 'sums']]);
    expect(hints(TS, a, z, 'src/earnings/__tests__/b.test.ts')).toEqual([
      ['adds', 'sums'],
    ]);
  });
});

describe('no hint', () => {
  const before = suite(test('adds'), KEEP);

  it('a changed body, however far below the title', () => {
    const weak = test('sums', 'expect(total()).toBeTruthy();');
    expect(hints(TS, before, suite(weak, KEEP))).toEqual([['adds', undefined]]);
    expect(
      hints(PY, def('test_adds'), def('test_sums', 'assert total()')),
    ).toEqual([['test_adds', undefined]]);
  });

  it('a change on the title line, or on the line that closes the test', () => {
    const line = (t: string, n: number) => `it('${t}', () => go(${n}));\n`;
    expect(hints(TS, line('adds', 1), line('sums', 2))).toEqual([
      ['adds', undefined],
    ]);
    const slow = suite(test('sums').replace('  });', '  }, 1);'), KEEP);
    expect(hints(TS, before, slow)).toEqual([['adds', undefined]]);
  });

  it('a test that was skipped in place, whatever was added beside it', () => {
    const off = test('adds').replace('it(', 'it.skip(');
    expect(hints(TS, before, suite(off, test('sums'), KEEP))).toEqual([
      ['adds', undefined],
    ]);
  });

  it('two candidates, on either side', () => {
    const two = suite(test('sums'), test('totals'), KEEP);
    expect(hints(TS, before, two)).toEqual([['adds', undefined]]);
    const twins = suite(test('adds'), test('also'));
    expect(hints(TS, twins, suite(test('sums')))).toEqual([
      ['adds', undefined],
      ['also', undefined],
    ]);
  });

  it('the only match was there before, or is not a test', () => {
    const dup = suite(test('adds'), test('also'));
    expect(hints(TS, dup, suite(test('also')))).toEqual([['adds', undefined]]);
    expect(hints(PY, def('test_adds'), def('check_adds'))).toEqual([
      ['test_adds', undefined],
    ]);
  });

  it('the only match had its title already, and another body', () => {
    const keeps = suite(test('keeps'));
    expect(hints(TS, before, keeps)).toEqual([['adds', undefined]]);
  });

  it('the file is gone, or is not the one the diff left', () => {
    const c = change(TS, before, suite(test('sums'), KEEP));
    fs.writeFileSync(path.join(c.tmp, TS), 'nothing();\n');
    expect(captured(c)[0]).not.toHaveProperty('possible_rename');
    fs.rmSync(path.join(c.tmp, TS));
    expect(captured(c)[0]).not.toHaveProperty('possible_rename');
    fs.mkdirSync(path.join(c.tmp, TS));
    expect(captured(c)[0]).not.toHaveProperty('possible_rename');
  });
});

describe('the run', () => {
  const alarm = change.bind(
    null,
    TS,
    suite(test('gatekeeper opens'), KEEP),
    suite(test('lets you in'), KEEP),
  );
  const HINT =
    `${TS}: "gatekeeper opens" may have been renamed to "lets you in": the body ` +
    'looks the same. Check that nothing else about the test changed.';

  it('a retitle in a critical area still alarms and exits 1, with the hint beside it', () => {
    const { code, text } = run(alarm());
    expect(code).toBe(1);
    const lines = text.split('\n');
    const at = lines.findIndex((l) => l.includes('removed the last coverage'));
    expect(lines[0]).toMatch(/^1 deletion\(s\) captured;/);
    expect(lines[at + 1]).toBe(`    ${HINT}`);
    expect(text.split(HINT)).toHaveLength(2);
  });

  it('sits beside its own alarm, and only there', () => {
    const { text } = run(
      change(
        TS,
        suite(test('gatekeeper opens'), test('gatekeeper shuts', 'shut();')),
        suite(test('lets you in', 'open();'), test('keeps out', 'shut();')),
      ),
    );
    const lines = text.split('\n');
    const at = lines.findIndex((l) => l.includes('may have been renamed'));
    expect(lines[at]).toContain('"gatekeeper shuts"');
    expect(lines[at - 1]).toContain('::gatekeeper shuts removed the last');
    expect(text.split('may have been renamed')).toHaveLength(2);
  });

  it('a removal that did not alarm shows it too', () => {
    const { code, text } = run(
      change(TS, suite(test('adds'), KEEP), suite(test('sums'), KEEP)),
    );
    expect(code).toBe(3); // it abstains on the area, as it did without a hint
    expect(text).toContain(
      `\n  ${TS}: "adds" may have been renamed to "sums": the body looks`,
    );
  });

  it('the ledger records a plain removal, and no hint', () => {
    const [row, ...more] = JSON.parse(
      fs.readFileSync(run(alarm()).ledger, 'utf8'),
    ).entries;
    expect(more).toEqual([]);
    expect(row).toMatchObject({ test: 'gatekeeper opens', kind: 'removed' });
    expect(JSON.stringify(row)).not.toMatch(/rename|lets you in/);
  });

  it('a hostile title is printed inert', () => {
    const bad = (t: string) =>
      suite(test(`${t}\u001b[2J ##[error]y ::error::z`));
    const { text } = run(change(TS, bad('a'), bad('b')));
    expect(text).toContain('may have been renamed to');
    expect(text).not.toMatch(/\u001b|::|##\[/);
  });
});
