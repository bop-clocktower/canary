// #2120 review: one diff file can hold several patches (`git format-patch`,
// `git log -p`). A test edited in one and gone in a later one is gone; one that
// comes back later is not, whichever way round the patches are printed.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';
import { findDeletions } from '../claude-code/katana/scripts/diffscan.mjs';
import { expandMovedOut } from '../claude-code/katana/scripts/movedout.mjs';

const OLD = 'src/flow.test.ts';
const NEW = 'src/flow.ts';
const AREA = 'src/gatekeeper.ts';
const NOW = { now: () => new Date('2026-07-21T00:00:00Z') };
const FILL = Array.from({ length: 9 }, (_, i) => `// line ${i}`);
const file = (...tests: string[]) => [
  "import { g } from './gatekeeper';",
  ...FILL,
  ...tests,
];
const OPENS = "it('opens', () => {});";
const EDITED = "it('opens', async () => {});";
const KEEP = "it('keeps', () => {});";

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

type Files = Record<string, string[]>;

/** One commit per tree; `sameTime` makes the dates say nothing. */
function series(trees: Files[], sameTime = false) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-series-'));
  tmps.push(tmp);
  let hour = 10;
  const git = (...args: string[]) => {
    const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
    const at = `2026-07-01T${hour}:00:00Z`;
    const env = {
      ...process.env,
      GIT_AUTHOR_DATE: at,
      GIT_COMMITTER_DATE: at,
    };
    const r = spawnSync('git', [...id, ...args], {
      cwd: tmp,
      env,
      encoding: 'utf8',
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  git('init', '-q', '-b', 'main');
  trees.forEach((tree, i) => {
    git('rm', '-rqf', '--ignore-unmatch', '.');
    const files: Files = { ...tree, 'src/clock.test.ts': ["it('x', f);"] };
    for (const [rel, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.writeFileSync(path.join(tmp, rel), body.join('\n') + '\n');
    }
    git('add', '-A');
    git('commit', '-qm', `change ${i}`, '--allow-empty');
    if (i === 0) git('checkout', '-qb', 'topic');
    if (!sameTime) hour += 1;
  });
  const range = 'main..HEAD';
  return {
    tmp,
    mail: git('format-patch', '--stdout', range),
    oldFirst: git('log', '-p', '--reverse', range),
    newFirst: git('log', '-p', range),
    joined: trees
      .slice(1)
      .map((_, i) => {
        const at = trees.length - 2 - i;
        return git('diff', `HEAD~${at + 1}`, `HEAD~${at}`);
      })
      .join(''),
  };
}
type Series = ReturnType<typeof series>;
const FORMS = ['mail', 'oldFirst', 'newFirst', 'joined'] as const;

function strict(s: Series, diff: string) {
  const map = path.join(s.tmp, '.git', 'areas.json');
  const areas = [{ path: AREA, risk_score: 0.9 }];
  const generated = '2026-07-20T00:00:00Z';
  fs.writeFileSync(map, JSON.stringify({ generated, areas }));
  const patch = path.join(s.tmp, '.git', 'd.patch');
  fs.writeFileSync(patch, diff);
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((l) => void out.push(String(l)));
  const args = ['--repo', s.tmp, '--strict', '--json', '--no-write'];
  const code = main(
    [...args, '--critical-areas', map, '--diff-file', patch],
    NOW,
  );
  vi.restoreAllMocks();
  const { captured } = JSON.parse(out.join('\n'));
  const names = captured.map(
    (d: { name: string; kind: string }) => `${d.name} ${d.kind}`,
  );
  return { code, names };
}
/** The same answer from every form. */
const each = (s: Series, want: object, forms: readonly string[] = FORMS) => {
  for (const form of forms) {
    const got = strict(s, s[form as (typeof FORMS)[number]]);
    expect({ form, ...got }).toEqual({ form, ...want });
  }
};

describe('edited in one patch, gone in a later one', () => {
  const GONE = { code: 1, names: ['opens removed'] };

  it('with its file renamed out of the tests', () => {
    const s = series([
      { [OLD]: file(OPENS) },
      { [OLD]: file(EDITED) },
      { [NEW]: file() },
    ]);
    each(s, GONE);
  });

  it('deleted from its file, or with it', () => {
    for (const last of [{ [OLD]: file(KEEP) }, {}] as Files[]) {
      const names = OLD in last ? GONE.names : ['keeps removed', ...GONE.names];
      const s = series([
        { [OLD]: file(OPENS, KEEP) },
        { [OLD]: file(EDITED, KEEP) },
        last,
      ]);
      // The file that stays still covers the area.
      each(s, { code: OLD in last ? 0 : 1, names });
    }
  });

  it('skipped in one patch and deleted in the next is a removal', () => {
    const skip = OPENS.replace('it(', 'it.skip(');
    const s = series([
      { [OLD]: file(OPENS) },
      { [OLD]: file(skip) },
      { [OLD]: file() },
    ]);
    each(s, GONE);
  });
});

describe('not gone', () => {
  const HERE = { code: 0, names: [] };

  it('deleted in one patch and back in a later one', () => {
    const trees: Files[] = [
      { [OLD]: file(OPENS, KEEP) },
      { [OLD]: file(KEEP) },
      { [OLD]: file(EDITED, KEEP) },
    ];
    each(series(trees), HERE);
    // The blobs alone tell the order when the dates do not.
    each(series(trees, true), HERE);
    const again = { [OLD]: file(OPENS, KEEP) };
    each(series([...trees, again], true), HERE);
  });

  it('a whole file deleted and back', () => {
    const s = series([{ [OLD]: file(OPENS) }, {}, { [OLD]: file(EDITED) }]);
    each(s, HERE);
  });

  it('a file, or a test, that the series itself adds and drops', () => {
    each(series([{}, { [OLD]: file(OPENS) }, {}]), HERE);
    const kept = { [OLD]: file(KEEP) };
    each(series([kept, { [OLD]: file(KEEP, OPENS) }, kept]), HERE);
  });

  it('a file renamed out of the tests and back', () => {
    const back = (...tests: string[]) =>
      series([
        { [OLD]: file(OPENS, KEEP) },
        { [NEW]: file(OPENS, KEEP) },
        { [OLD]: file(...tests) },
      ]);
    each(back(OPENS, KEEP), HERE);
    each(back(EDITED, KEEP), HERE);
    // One that did not come back with it is gone.
    const edited = { [NEW]: file(EDITED, KEEP) };
    const again = { [OLD]: file(EDITED, KEEP) };
    const there = { [NEW]: file(OPENS, KEEP) };
    const here = { [OLD]: file(OPENS, KEEP) };
    each(series([here, there, edited, again]), HERE);
    const without = { code: 0, names: ['opens removed'] };
    each(back(KEEP), without);
    // Nor one dropped as it left, while it was away, or before.
    const [all, kept] = [file(OPENS, KEEP), file(KEEP)];
    const start = { [OLD]: all };
    const end = { [OLD]: kept };
    each(series([start, { [NEW]: kept }, end]), without);
    each(series([start, { [NEW]: all }, { [NEW]: kept }, end]), without);
    each(series([start, end, { [NEW]: kept }, end]), without);
  });
});

it('a title katana could not read before an edit is no new test', () => {
  const wrapped = ['it(', "  'opens',", '  () => {},', ');'];
  const s = series([
    { [OLD]: file(...wrapped) },
    { [OLD]: file(OPENS) },
    { [NEW]: file() },
  ]);
  each(s, { code: 1, names: ['opens removed'] });
});

it('another file at the old path does not bring the tests back', () => {
  const other = 'src/other.ts';
  const text = Array.from({ length: 9 }, (_, i) => `const o${i} = ${i};`);
  const s = series([
    { [OLD]: file(OPENS), [other]: text },
    { [NEW]: file(OPENS), [other]: text },
    { [NEW]: file(OPENS), [OLD]: text },
  ]);
  each(s, { code: 1, names: ['opens removed'] });
});

describe('the old file is what the patches before the rename left', () => {
  const MOCK = "vi.mock('./gatekeeper');";

  it('so a base they changed is still certain', () => {
    const s = series([
      { [OLD]: file(OPENS, KEEP, MOCK) },
      { [OLD]: file("it('opens', later);", KEEP, MOCK) },
      { [OLD]: file(EDITED, KEEP, MOCK) },
      { [NEW]: file(EDITED, MOCK) }, // KEEP and EDITED are in one hunk
    ]);
    const { mail } = s;
    const source = { repo: s.tmp, base: 'main', ownDiff: false };
    const { sections, movedOut } = expandMovedOut(mail, source);
    expect(movedOut).toEqual([{ from: OLD, to: NEW, read: true }]);
    const deletion = sections.filter((x) => x.moved);
    expect(deletion).toMatchObject([{ unsure: false }]);
  });

  it('and the disk is what the patches after it made', () => {
    const s = series([
      { [OLD]: file(OPENS, KEEP) },
      { [NEW]: file(OPENS, KEEP) },
      { [NEW]: file(KEEP) },
    ]);
    const source = { repo: s.tmp, base: null, ownDiff: false };
    const names = (diff: string) =>
      findDeletions(expandMovedOut(diff, source).sections).map((d) => d.name);
    for (const form of FORMS)
      expect(names(s[form])).toEqual(['keeps', 'opens']);
    // A disk that has moved on since is still better than nothing.
    const disk = path.join(s.tmp, NEW);
    fs.writeFileSync(disk, [...FILL.slice(3), KEEP].join('\n'));
    expect(names(s.mail)).toEqual(['keeps']);
  });

  it('but a base they do not fit is still used', () => {
    // The series starts after main: its first patch does not fit main's file.
    const cut = (...tests: string[]) => [...file().slice(0, 6), ...tests];
    const trees: Files[] = [
      { [OLD]: file(OPENS, KEEP) },
      { [OLD]: cut(OPENS, KEEP) },
      { [OLD]: cut(KEEP) },
      { [NEW]: cut(KEEP) },
    ];
    const later = (mail: string) => mail.slice(mail.indexOf('\nFrom ') + 1);
    const out = series(trees);
    fs.rmSync(path.join(out.tmp, NEW));
    const names = ['keeps removed', 'opens removed'];
    expect(strict(out, later(out.mail))).toEqual({ code: 1, names });
    // main's file has the test, but it was dropped before the file left.
    const s = series([...trees, { [OLD]: cut(KEEP) }]);
    const got = strict(s, later(s.mail));
    expect(got).toEqual({ code: 0, names: ['opens removed'] });
  });
});

it('a skip of one test does not turn into the removal of its namesake', () => {
  const py = 'tests/test_a.py';
  const two = (skip: string[]) => [
    ...['class A:', '    def test_x(self): pass', ...FILL],
    ...['class B:', ...skip, '    def test_x(self): pass'],
  ];
  const after = two(['    @pytest.mark.skip']);
  after.splice(1, 1);
  const s = series([{ [py]: two([]) }, { [py]: after }]);
  expect(findDeletions(s.joined)).toMatchObject([{ kind: 'skipped' }]);
});

it('a log that does not show its order records the deletion', () => {
  const s = series(
    [{ [OLD]: file(OPENS) }, { [OLD]: file(EDITED) }, { [OLD]: file(KEEP) }],
    true,
  );
  for (const log of [s.oldFirst, s.newFirst]) {
    const blind = log.replace(/^index .*\n/gm, '');
    expect(findDeletions(blind)).toMatchObject([{ name: 'opens' }]);
  }
});

describe('one patch has no order', () => {
  it('two renames that hand a path on, with a binary file between', () => {
    // b becomes a (with its test edited), and a leaves the tests.
    const [a, b] = ['src/a.test.ts', 'src/b.test.ts'];
    const many = (n: string) => FILL.map((l) => `${l} ${n.repeat(60)}`);
    const bin = 'src/m.bin';
    const old = [...many('a'), OPENS];
    const before = { [a]: old, [b]: [...many('b'), EDITED], [bin]: ['\0a'] };
    const after = {
      [a]: [...many('b'), OPENS],
      'src/z.ts': [...old, '// z'],
      [bin]: ['\0b'],
    };
    const s = series([before, after]);
    const git = (...args: string[]) =>
      spawnSync('git', args, { cwd: s.tmp, encoding: 'utf8' }).stdout;
    const diff = git('diff', '-B01', '-M', 'main', 'HEAD');
    expect(diff).toContain(`rename to ${a}`);
    expect(diff).toContain('rename to src/z.ts');
    expect(diff).toContain('Binary files');
    expect(strict(s, diff)).toEqual({ code: 0, names: [] });
  });
});

it('a deleted file whose name ends in a space keeps it', () => {
  const odd = 'tests/a.test.ts ';
  const s = series([{ [odd]: file(OPENS) }, {}]);
  expect(findDeletions(s.joined)).toMatchObject([{ file: odd }]);
  const inner = 'tests/a b.test.ts';
  const t = series([{ [inner]: file(OPENS) }, {}]);
  expect(t.joined).toContain(`${inner}\t\n`);
  expect(findDeletions(t.joined)).toMatchObject([{ file: inner }]);
});
