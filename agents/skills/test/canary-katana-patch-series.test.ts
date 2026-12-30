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
import { numberPatches } from '../claude-code/katana/scripts/patchorder.mjs';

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
    // No text between the commits, so only the files tell them apart.
    bare: git('log', '-p', '--format=', range),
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
const FORMS = ['mail', 'oldFirst', 'newFirst', 'bare', 'joined'] as const;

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

describe('a title the file already had when the series adds it again', () => {
  const again = ["describe('g', () => {", `  ${OPENS}`, '});'];
  const start = { [OLD]: file(OPENS) };
  const twice = { [OLD]: file(OPENS, ...FILL, ...again) };
  const names = ['g removed', 'opens removed'];
  /** `git log` with no text between its patches, and with no blob ids. */
  const bare = (s: Series) => {
    const args = ['log', '-p', '--reverse', '--format=', 'main..HEAD'];
    const git = { cwd: s.tmp, encoding: 'utf8' } as const;
    const joined = spawnSync('git', args, git).stdout;
    return [joined, s.mail, s.oldFirst, s.newFirst].flatMap((d) => [
      d,
      d.replace(/^index .*\n/gm, ''),
    ]);
  };

  it.each<[string, Files]>([
    ['renames the file', { [NEW]: file() }],
    ['empties the file', { [OLD]: file() }],
    ['deletes the file', {}],
  ])('is gone when the later patch takes both: it %s', (_, last) => {
    const s = series([start, twice, last]);
    for (const diff of bare(s)) {
      const got = strict(s, diff);
      // A suite the series itself added is no loss.
      expect(got).toEqual({ code: 1, names: ['opens removed'] });
    }
    each(s, { code: 1, names: ['opens removed'] });
  });

  it('or when the old file cannot be read', () => {
    const s = series([start, twice, { [NEW]: file(...FILL) }]);
    expect(s.mail).toContain('rename to');
    fs.rmSync(path.join(s.tmp, NEW));
    fs.rmSync(path.join(s.tmp, '.git'), { recursive: true });
    fs.mkdirSync(path.join(s.tmp, '.git'));
    // Recorded, and no pass: what the file covered cannot be read either.
    each(s, { code: 3, names });
  });

  it('but not when the later patch takes only what the series added', () => {
    each(series([start, twice, start]), { code: 0, names: [] });
    const skipped = { [OLD]: file(OPENS, ...FILL, "it.skip('opens', f);") };
    each(series([start, twice, start, skipped, {}]), {
      code: 1,
      names: ['opens removed'],
    });
    // A skip is one declaration, not two.
    each(series([start, skipped, { [OLD]: file() }]), {
      code: 1,
      names: ['opens removed'],
    });
  });

  it('but a longer title that starts the same is another test', () => {
    const more = { [OLD]: file("it('opens twice', f);") };
    const both = { [OLD]: file("it('opens twice', f);", OPENS) };
    each(series([more, both, more]), { code: 0, names: [] });
  });

  it('nor is one that a file of the series gained later', () => {
    const made = { 'src/n.test.ts': file(KEEP) };
    const more = { 'src/n.test.ts': file(KEEP, OPENS) };
    const s = series([{}, made, more, made]);
    each(s, { code: 0, names: [] });
    fs.rmSync(path.join(s.tmp, 'src/n.test.ts'));
    each(s, { code: 0, names: [] });
  });

  it('and it is not gone from a file that left the tests', () => {
    const more = { [OLD]: file(...FILL, "it('opens twice', f);") };
    const both = { [OLD]: file(...FILL, "it('opens twice', f);", OPENS) };
    each(series([more, both, { [NEW]: file(...FILL) }]), {
      code: 1,
      names: ['opens twice removed'],
    });
  });

  it('a Python test counts like any other', () => {
    const py = 'tests/test_flow.py';
    const def = ['    def test_opens(self):', '        pass'];
    const one = ['import gatekeeper', 'class TestA:', ...def];
    const two = [...one, 'class TestB:', ...def];
    const names = ['test_opens removed'];
    const both = series([{ [py]: one }, { [py]: two }, {}]);
    for (const diff of bare(both))
      expect(strict(both, diff).names).toEqual(names);
    const again = series([{ [py]: one }, { [py]: two }, { [py]: one }]);
    each(again, { code: 0, names: [] });
  });

  it('a later patch that cannot be read in full may take them all', () => {
    const edit = { [OLD]: [...file(OPENS, ...FILL, ...again), '// end'] };
    const out = { [NEW]: [...edit[OLD], '// out'] };
    const s = series([start, twice, edit, out]);
    fs.rmSync(path.join(s.tmp, NEW));
    // Without the patch between them, the rename fits nothing.
    const patches = s.mail.split(/^(?=From \w{40} )/m);
    expect(patches).toHaveLength(3);
    const gap = (patches[0] + patches[2]).replace(/^index .*\n/gm, '');
    expect(strict(s, gap).names).toContain('opens removed');

    const cut = series([start, twice, {}]);
    const first = cut.mail.indexOf("\n-it('opens'");
    const short = cut.mail.slice(0, cut.mail.indexOf('\n', first + 1) + 1);
    expect(strict(cut, short).names).toContain('opens removed');
  });

  it('a file the series made and dropped was never there', () => {
    // Neither the blob ids nor the dates say which patch came first.
    const s = series([{}, { [OLD]: file(OPENS) }, {}], true);
    const log = s.oldFirst.replace(/^index .*\n/gm, '');
    expect(strict(s, log)).toEqual({ code: 0, names: [] });
    // Nor does it need the repo: a new file is a new file.
    expect(findDeletions(log)).toEqual([]);
  });
});

it('a renamed file that a later patch deletes shows what it was', () => {
  const s = series([
    { [OLD]: file(...FILL, OPENS) },
    { [NEW]: file(...FILL) },
    {},
  ]);
  const [, rename] = s.mail.split('rename to');
  expect(rename.split('From ')[0]).not.toMatch(/^.import/m);
  const git = (...args: string[]) => spawnSync('git', args, { cwd: s.tmp });
  // The base has no such file: the series starts from another branch.
  git('checkout', '-q', '--orphan', 'bare');
  git('rm', '-rqf', '.');
  const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
  git(...id, 'commit', '-qm', 'none', '--allow-empty');
  git('branch', '-f', 'main', 'bare');
  fs.mkdirSync(path.join(s.tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(s.tmp, 'src/clock.test.ts'), "it('x', f);");
  each(s, { code: 1, names: ['opens removed'] });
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

  describe('a file renamed out of the tests and back', () => {
    const [all, kept] = [file(OPENS, KEEP), file(KEEP)];
    const there = { [NEW]: all };
    // Bare, nothing shows which rename came first: rows, but no alarm.
    const told = ['mail', 'oldFirst', 'newFirst', 'joined'];
    const without = { code: 0, names: ['opens removed'] };

    it.each([
      ['as it was', OPENS],
      ['edited', EDITED],
    ])('keeps a test that came back %s', (_, test) => {
      const s = series([{ [OLD]: all }, there, { [OLD]: file(test, KEEP) }]);
      const both = { code: 0, names: ['keeps removed', 'opens removed'] };
      each(s, HERE, told);
      each(s, both, ['bare']);
    });

    it('keeps a test that was edited while it was away', () => {
      const edited = { [NEW]: file(EDITED, KEEP) };
      const again = { [OLD]: file(EDITED, KEEP) };
      each(series([{ [OLD]: all }, there, edited, again]), HERE);
    });

    it('records one that did not come back with it', () => {
      // Bare, the order is unknown here too, and the wrong test gets the row.
      each(series([{ [OLD]: all }, there, { [OLD]: kept }]), without, told);
    });

    it.each<[string, Files[]]>([
      ['as the file left', [{ [NEW]: kept }]],
      ['while it was away', [{ [NEW]: all }, { [NEW]: kept }]],
      ['before it left', [{ [OLD]: kept }, { [NEW]: kept }]],
    ])('records one dropped %s', (_, between) => {
      const s = series([{ [OLD]: all }, ...between, { [OLD]: kept }]);
      each(s, without, told);
      // Bare, the other test may get a row as well.
      const { code, names } = strict(s, s.bare);
      expect(code).toBe(0);
      expect(names).toContain('opens removed');
    });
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

it('edits that a merge joined, then a rename out, are a removal', () => {
  const SHUTS = "it('shuts', () => {});";
  const flow = (...ends: string[]) => [...file(ends[0]!), ...FILL, ends[1]!];
  const s = series([
    { [OLD]: flow(OPENS, SHUTS) },
    { [OLD]: flow(EDITED, SHUTS) },
  ]);
  const at = '2026-07-01T15:00:00Z';
  const env = { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };
  const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
  const git = (...args: string[]) => {
    const r = spawnSync('git', [...id, ...args], {
      ...{ cwd: s.tmp, env, encoding: 'utf8' as const },
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  const write = (rel: string, lines: string[]) =>
    fs.writeFileSync(path.join(s.tmp, rel), lines.join('\n') + '\n');
  git('checkout', '-qb', 'side', 'main');
  write(OLD, flow(OPENS, "it('shuts', async () => {});"));
  git('commit', '-qam', 'side');
  git('checkout', '-q', 'topic');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  git('mv', OLD, NEW);
  write(NEW, [...file(), ...FILL]);
  git('commit', '-qam', 'out');
  // The merge that made the renamed file is not in the log.
  for (const args of [['--format='], [], ['--reverse', '--format=']]) {
    const got = strict(s, git('log', '-p', ...args, 'main..HEAD'));
    expect(got).toEqual({ code: 1, names: ['opens removed', 'shuts removed'] });
  }
});

describe('a merge that threw an edit away (#2133)', () => {
  /** Two branches off `main`, one commit each; the merge keeps `keep`. */
  function branches(
    ours: Files,
    theirs: Files,
    keep: 'ours' | 'theirs',
    { late = 'theirs', start = { [OLD]: file(...FILL, OPENS) } as Files } = {},
  ) {
    const s = series([start, ours]);
    const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
    const git = (hour: number, ...args: string[]) => {
      const at = `2026-07-01T${hour}:00:00Z`;
      const env = {
        ...process.env,
        GIT_AUTHOR_DATE: at,
        GIT_COMMITTER_DATE: at,
      };
      const r = spawnSync('git', [...id, ...args], {
        ...{ cwd: s.tmp, env, encoding: 'utf8' as const },
      });
      if (r.status !== 0) throw new Error(r.stderr);
      return r.stdout;
    };
    git(9, 'checkout', '-qb', 'side', 'main');
    git(9, 'rm', '-q', ...Object.keys(start));
    for (const [rel, body] of Object.entries(theirs))
      fs.writeFileSync(path.join(s.tmp, rel), body.join('\n') + '\n');
    git(9, 'add', '-A');
    git(late === 'theirs' ? 15 : 9, 'commit', '-qm', 'side');
    const [on, off] = keep === 'ours' ? ['topic', 'side'] : ['side', 'topic'];
    git(16, 'checkout', '-q', on);
    git(16, 'merge', '-q', '-s', 'ours', '-m', 'merge', off);
    const log = (...args: string[]) =>
      git(16, 'log', '-p', ...args, 'main..HEAD');
    const diffs = {
      bare: log('--format='),
      bareOld: log('--format=', '--reverse'),
      log: log(),
      logOld: log('--reverse'),
      mail: git(16, 'format-patch', '--stdout', 'main..HEAD'),
    };
    return { s, diffs };
  }
  const all = (
    { s, diffs }: ReturnType<typeof branches>,
    want: ReturnType<typeof strict>,
  ) => {
    for (const [form, diff] of Object.entries(diffs))
      expect({ form, ...strict(s, diff) }).toEqual({ form, ...want });
  };
  const out = { [NEW]: file(...FILL) };
  const edited = { [OLD]: file(...FILL, EDITED) };
  const gone = { code: 1, names: ['opens removed'] };

  it.each(['ours', 'theirs'] as const)(
    'the removal is recorded, with the %s branch the later one',
    (late) => {
      all(branches(out, edited, 'ours', { late }), gone);
      all(branches(edited, out, 'theirs', { late }), gone);
    },
  );

  it('so is a muted, a parameterised and a Python one', () => {
    const each = (n: number, arg: string) =>
      file(
        ...FILL,
        `it.each([${n}])(`,
        `  'opens',`,
        `  (${arg}) => {},`,
        ');',
      );
    const muted = { [OLD]: file(...FILL, "it.skip('opens', () => {});") };
    all(branches(out, muted, 'ours'), gone);
    const start = { [OLD]: each(1, 'a') };
    all(branches(out, { [OLD]: each(1, 'b') }, 'ours', { start }), gone);
    const PY = 'src/test_flow.py';
    const fill = FILL.map((l) => l.replace('//', '#'));
    const py = ['from .gatekeeper import g', ...fill];
    const def = ['def test_opens():', '    pass'];
    const skipped = { [PY]: [...py, '@pytest.mark.skip', ...def] };
    const from = { start: { [PY]: [...py, ...def] } };
    const left = { 'src/flow.py': py };
    all(branches(left, skipped, 'ours', from), {
      code: 1,
      names: ['test_opens removed'],
    });
  });

  it('a test that is added again after the file left is there', () => {
    const start = { [OLD]: file(...FILL, OPENS, KEEP) };
    const less = { [OLD]: file(...FILL, KEEP) };
    const left = { [NEW]: file(...FILL, KEEP) };
    const want = { code: 0, names: [] };
    each(series([start, left, less, start]), want);
    each(series([start, left, {}, start]), want);
    // Edited after it came back with its file.
    const moved = { [NEW]: file(...FILL, OPENS, KEEP) };
    const later = { [OLD]: file(...FILL, EDITED, KEEP) };
    each(series([start, moved, start, later]), want);
  });
});

describe('the order of joined diffs, from their paths', () => {
  type Section = Record<string, unknown>;
  const edit = (file: string, more: Section = {}) => ({
    ...{ was: file, file, patch: 0, ...more },
  });
  const move = (was: string, file: string, more: Section = {}) =>
    edit(file, { was, ...more });
  const order = (...sections: Section[]) =>
    numberPatches(sections as never).map((s: Section) => Number(s.patch) + 0);

  it.each([
    ['an edit of the new path', [edit('b'), move('a', 'b')], [0, -1]],
    ['an edit of the old path', [move('a', 'b'), edit('a')], [0, -1]],
    ['the same, oldest first', [move('a', 'b'), edit('b')], [0, 1]],
    ['and for the old path', [edit('a'), move('a', 'b')], [0, 1]],
  ])('%s says which way they run', (_l, sections, want) => {
    expect(order(...sections)).toEqual(want);
  });

  it.each([
    ['makes a new file there', edit('a', { created: true })],
    ['moves another file there', move('c', 'a')],
    ['rewrites it, by its blob', edit('a', { oids: ['1', '9'] })],
  ])('one diff that moves a file away and %s stays one', (_l, next) => {
    expect(order(move('a', 'b', { oids: ['1', '2'] }), next)).toEqual([0, 0]);
    if (!('oids' in next)) expect(order(move('a', 'b'), next)).toEqual([0, 0]);
  });

  it.each([
    ['a new file at the old path', edit('a', { created: true })],
    ['another file moved there', move('c', 'a')],
  ])('%s in a later diff does not turn the order round', (_l, next) => {
    // `x` is edited in both, so there are two diffs.
    const sections = [edit('x'), move('a', 'b'), edit('x'), next];
    expect(order(...sections)).toEqual([0, 0, 1, 1]);
  });

  it('an edit from another blob than the rename is another diff', () => {
    const sections = [
      move('a', 'b', { oids: ['3', '4'] }),
      edit('a', { oids: ['1', '2'] }),
    ];
    expect(order(...sections)).toEqual([0, -1]);
    expect(
      order(...sections.map((s) => ({ ...s, patch: 0 })).reverse()),
    ).toEqual([0, 1]);
  });

  it.each([
    ['rewrites the file it moves away', edit('a', { oids: ['1', '9'] })],
    ['moves another file there first', move('c', 'a', { oids: ['5', '6'] })],
    [
      'makes a new file there first',
      edit('a', { oids: ['0', '9'], created: true }),
    ],
  ])('one diff that %s stays one', (_l, first) => {
    const away = move('a', 'b', { oids: ['1', '2'] });
    expect(order(first, away)).toEqual([0, 0]);
  });

  it.each([
    ['exact', {}, {}],
    ['known by their blobs', { oids: ['1', '2'] }, { oids: ['2', '3'] }],
  ])('two renames in a row, %s, are two diffs', (_l, one, two) => {
    expect(order(move('c', 'a', one), move('a', 'b', two))).toEqual([0, 1]);
  });

  it('a mail series keeps its order whatever the paths say', () => {
    const [first, second] = [{ source: 'From' }, { source: 'From', patch: 1 }];
    const sections = [move('a', 'b', first), edit('a', second)];
    expect(order(...sections)).toEqual([0, 1]);
  });

  it('a rename in one commit does not split the next', () => {
    const at = (patch: number, date: number) => ({
      ...{ source: 'commit', patch, date },
    });
    const sections = [
      move('a', 'b', at(0, 1)),
      edit('x', at(1, 2)),
      edit('a', at(1, 2)),
    ];
    expect(order(...sections)).toEqual([0, 1, 1]);
  });
});
