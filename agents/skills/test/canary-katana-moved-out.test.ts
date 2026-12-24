// #2120: a test file renamed to a path no runner collects stops running, so its
// tests are recorded as if the file had been deleted. Every diff here is git's
// own, and the last block runs the real CLI.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';

const CLI = fileURLToPath(
  new URL('../claude-code/katana/scripts/cli.mjs', import.meta.url),
);
const DIR = 'src/earnings';
const OLD = `${DIR}/flow.test.ts`;
const NEW = `${DIR}/flow.ts`;
const AREA = `${DIR}/gatekeeper.ts`;
const IMPORT = "import { isOpen } from './gatekeeper';";
const REST = Array.from({ length: 12 }, (_, i) => `it('t${i}', () => {});`);
const NAMES = REST.map((_, i) => `t${i}`).sort();
const BODY = [IMPORT, ...REST];
// A test beside the area that has nothing to do with it, so that an alarm can
// only come from the area's own tests, not from an emptied directory.
const CLOCK = { [`${DIR}/clock.test.ts`]: ["it('ticks', () => {});"] };
const NOW = { now: () => new Date('2026-07-21T00:00:00Z') };

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

type Files = Record<string, string[]>;

function repo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-moved-'));
  tmps.push(tmp);
  const git = (...args: string[]) => {
    const id = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com'];
    const r = spawnSync('git', [...id, ...args], {
      cwd: tmp,
      encoding: 'utf8',
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  /** Make the tree exactly `files`, and commit it. */
  const commit = (files: Files, message: string) => {
    git('rm', '-rqf', '--ignore-unmatch', '.');
    for (const [rel, body] of Object.entries(files)) {
      const abs = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, body.join('\n') + '\n');
    }
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD').trim();
  };
  git('init', '-q', '-b', 'main');
  return { tmp, git, commit };
}

/** `before` on main, `after` on a branch, and the two trees' own diff. */
function change(before: Files, after: Files, ...flags: string[]) {
  const r = repo();
  r.commit(before, 'chore: start');
  r.git('checkout', '-qb', 'topic');
  const sha = r.commit(after, 'refactor: tidy\n\nTicket: PROJ-7');
  return { ...r, sha, diff: r.git('diff', '-M', ...flags, 'main', 'HEAD') };
}

type Run = { tmp: string; diff?: string };

function run({ tmp, diff }: Run, ...flags: string[]) {
  const map = path.join(tmp, '.git', 'areas.json');
  fs.mkdirSync(path.dirname(map), { recursive: true });
  const areas = [{ path: AREA, risk_score: 0.9 }];
  const generated = '2026-07-20T00:00:00Z';
  fs.writeFileSync(map, JSON.stringify({ generated, areas }));
  const args = ['--repo', tmp, '--strict', '--critical-areas', map, ...flags];
  if (diff !== undefined) {
    const patch = path.join(tmp, '.git', 'd.patch');
    fs.writeFileSync(patch, diff);
    args.push('--diff-file', patch);
  }
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s) => void out.push(String(s)));
  const code = main(args, NOW);
  vi.restoreAllMocks();
  return { code, text: out.join('\n') };
}

const json = (c: Run) => {
  const { code, text } = run(c, '--json', '--no-write');
  return { code, ...JSON.parse(text) };
};
/** `file: name` of everything captured. */
const captured = (c: Run) =>
  json(c).captured.map((d: { file: string; name: string; kind: string }) => {
    expect(d.kind).toBe('removed');
    return `${d.file}: ${d.name}`;
  });
const at = (file: string, names = NAMES) => names.map((n) => `${file}: ${n}`);
/** The same commit read by katana's own git diff, not from a file. */
const own = ({ tmp }: Run): Run => ({ tmp });
/** The tree and the diff, with no git repository to ask. */
const noGit = <T extends Run>(c: T): T => {
  fs.rmSync(path.join(c.tmp, '.git'), { recursive: true, force: true });
  return c;
};

describe('a test file renamed to a non-test path', () => {
  it('counts as deleting it does: same tests, same alarm, the old path', () => {
    const moved = change({ [OLD]: BODY }, { [NEW]: BODY });
    expect(moved.diff).toContain('similarity index 100%');
    expect(moved.diff).not.toContain('\n-');
    const gone = change({ [OLD]: BODY }, { 'a.txt': ['x'] });
    for (const c of [moved, own(moved)]) {
      const [a, b] = [json(c), json(gone)];
      expect(a.code).toBe(1);
      expect(a.captured).toEqual(b.captured);
      expect(a.findings).toEqual(b.findings);
      expect(captured(c)).toEqual(at(OLD));
    }
  });

  it('a test already skipped counts as it does in a deleted file', () => {
    const body = [IMPORT, "it.skip('off', () => {});", "xit('x', () => {});"];
    const moved = change({ [OLD]: body }, { [NEW]: body });
    const gone = change({ [OLD]: body }, { 'a.txt': ['x'] });
    expect(json(moved).captured).toEqual(json(gone).captured);
    expect(captured(moved)).toEqual(at(OLD, ['off']));
  });

  it('a mock of the area excuses it, as it excuses a deletion', () => {
    const body = ["vi.mock('./gatekeeper');", ...BODY];
    const moved = json(
      change({ [OLD]: body, ...CLOCK }, { [NEW]: body, ...CLOCK }),
    );
    const gone = json(change({ [OLD]: body, ...CLOCK }, CLOCK));
    expect([moved.code, moved.areas]).toEqual([gone.code, gone.areas]);
    expect(moved.code).toBe(3);
  });

  it('coverage that remains keeps it quiet, but it is still recorded', () => {
    const kept = { [`${DIR}/gatekeeper.test.ts`]: BODY };
    const c = change({ [OLD]: BODY, ...kept }, { [NEW]: BODY, ...kept });
    expect(json(c).code).toBe(0);
    expect(captured(c)).toEqual(at(OLD));
  });

  it('says so in the text', () => {
    const { text } = run(change({ [OLD]: BODY }, { [NEW]: BODY }));
    expect(text).toContain(
      `  ${OLD} was renamed to ${NEW}, which is not a test path, so its 12 ` +
        'test(s) no longer run.',
    );
    expect(text).toContain(`${OLD}::t0 removed the last coverage of ${AREA}`);
  });

  it('Python, and paths git quotes or leaves with a space', () => {
    const py = ['def test_a():', '    pass', '', 'def test_b():', '    pass'];
    for (const [from, to] of [
      ['pkg/test_flow.py', 'pkg/flow.py'],
      ['pkg/test_flöw.py', 'pkg/flöw.py'],
      ['pkg/a b/test_flow it.py', 'pkg/a b/flow it.py'],
      ['pkg/x"q\\1_test.py', 'pkg/x"q\\1.py'],
    ]) {
      const c = change({ [from]: py }, { [to]: py });
      const want = at(from, ['test_a', 'test_b']);
      expect(captured(c)).toEqual(want);
      expect(captured(own(c))).toEqual(want);
      const edited = change({ [from]: py }, { [to]: [...py, '# end'] }, '-M10');
      expect(edited.diff).toContain('rename from ');
      expect(edited.diff).toContain('\n@@');
      expect(captured(edited)).toEqual(want);
      expect(captured(noGit(c))).toEqual(want);
    }
  });
});

describe('renamed and edited', () => {
  it('each old test once, none that the diff added', () => {
    const after = [IMPORT, ...REST.slice(1), "it('fresh', () => {});"];
    const c = change({ [OLD]: BODY }, { [NEW]: after });
    expect(c.diff).toContain(`rename from ${OLD}`);
    expect(c.diff).toContain("\n-it('t0'");
    for (const read of [() => c, () => own(c), () => noGit(c)]) {
      expect(captured(read())).toEqual(at(OLD));
      expect(json(read()).code).toBe(1);
    }
  });

  it('a retitled test gets no hint: it no longer runs under any title', () => {
    const after = BODY.map((l) => l.replace("'t0'", "'renamed'"));
    const c = change({ [OLD]: BODY }, { [NEW]: after });
    const first = json(c).captured[0];
    expect(first).toMatchObject({ name: 't0', file: OLD });
    expect(first).not.toHaveProperty('possible_rename');
  });

  it('two test names, one rename: still nothing for the tests kept', () => {
    const [from, to] = [`${DIR}/a.test.ts`, `${DIR}/a.spec.ts`];
    const c = change({ [from]: BODY }, { [to]: BODY.slice(0, -1) });
    expect(captured(c)).toEqual([`${to}: t11`]);
  });
});

describe('not a move out of the tests', () => {
  it.each([
    ['another convention', 'a/foo.test.ts', 'a/foo.spec.ts'],
    ['Python conventions', 'a/test_a.py', 'a/a_test.py'],
    ['a new path git quotes', 'a/test_ö.py', 'a/ö_test.py'],
    ['case only', 'a/Foo.test.ts', 'a/foo.test.ts'],
    ['another test directory', 'tests/a.ts', 'e2e/a.ts'],
    ['a test file nobody walks', 'a/foo.test.ts', 'dist/foo.test.ts'],
    ['into the tests', 'a/foo.ts', 'a/foo.test.ts'],
    ['neither is a test', 'a/foo.ts', 'a/bar.ts'],
  ])('%s records nothing', (_, from, to) => {
    // Through the index: a case-only rename is one file on some disks.
    const r = repo();
    r.commit({ [from]: BODY }, 'chore: start');
    r.git('mv', '-f', from, path.dirname(to) === 'a' ? to : 'moved');
    if (path.dirname(to) !== 'a') {
      fs.mkdirSync(path.join(r.tmp, path.dirname(to)), { recursive: true });
      r.git('mv', 'moved', to);
    }
    const diff = r.git('diff', '--cached', '-M', 'HEAD');
    expect(diff).toContain('\nrename to ');
    const got = json({ tmp: r.tmp, diff });
    expect(got.captured).toEqual([]);
    expect(got).not.toHaveProperty('renamed_out');
    expect(got.code).toBe(0);
  });

  it('a copy leaves the tests where they were', () => {
    const c = change({ [OLD]: BODY }, { [OLD]: BODY, [NEW]: BODY });
    c.git('config', 'diff.renames', 'copies');
    const diff = c.git('diff', '-C', '--find-copies-harder', 'main', 'HEAD');
    expect(diff).toContain(`copy from ${OLD}`);
    expect(captured({ ...c, diff })).toEqual([]);
    expect(captured(own(c))).toEqual([]);
  });

  it('a file with no tests in it says nothing', () => {
    const lines = REST.map((_, i) => `export const v${i} = ${i};`);
    const c = change({ 'tests/util.ts': lines }, { 'src/util.ts': lines });
    const got = json(c);
    expect([got.captured, got.code]).toEqual([[], 0]);
    expect(got).not.toHaveProperty('renamed_out');
  });
});

describe('whatever way git was asked', () => {
  it.each(['copies', 'false', 'true'])('diff.renames=%s', (value) => {
    const c = change({ [OLD]: BODY }, { [NEW]: BODY });
    c.git('config', 'diff.renames', value);
    expect(captured(own(c))).toEqual(at(OLD));
  });

  it('--no-renames, and a rename beside a copy', () => {
    const plain = change({ [OLD]: BODY }, { [NEW]: BODY }, '--no-renames');
    expect(plain.diff).not.toContain('rename from');
    expect(captured(plain)).toEqual(at(OLD));
    const two = change({ [OLD]: BODY }, { [NEW]: BODY, 'z.ts': BODY }, '-C');
    expect(two.diff).toContain('copy from');
    expect(two.diff).toContain('rename from');
    expect(captured(two)).toEqual(at(OLD));
  });

  it('a new file at the old path that has the tests keeps them', () => {
    // git only breaks a rewritten file apart when it is not a small one.
    const long = [...BODY, ...REST.map(() => `// ${'-'.repeat(60)}`)];
    const c = change({ [OLD]: long }, { [NEW]: long, [OLD]: ['x'] }, '-B');
    expect(c.diff).toContain('dissimilarity index');
    expect(captured(c)).toEqual(at(OLD));
    const back = c.diff.replace('\n+x', "\n+it('t0', () => {});");
    expect(captured({ ...c, diff: back })).toEqual(at(OLD, NAMES.slice(1)));
  });
});

describe('the text a rename sits in', () => {
  const pure = () => change({ [OLD]: BODY }, { [NEW]: BODY });

  it('a header with no similarity line is an unedited rename', () => {
    const c = noGit(pure());
    const diff = c.diff.replace(/^similarity index.*\n/m, '');
    expect(captured({ ...c, diff })).toEqual(at(OLD));
  });

  it('a plain section after it is a file of its own', () => {
    const c = pure();
    const plain = `--- a/e2e/a.test.ts\n+++ b/e2e/a.test.ts\n@@ -1 +0,0 @@\n-it('a', () => {});\n`;
    const got = captured({ ...c, diff: c.diff + plain });
    expect(got).toEqual(['e2e/a.test.ts: a', ...at(OLD)]);
  });

  it('the prose of a mail names no rename', () => {
    const c = pure();
    const prose = '-- \n2.50.0\n\nSubject: x\n\nrename to other.ts\n---\n';
    const edit = `diff --git a/z b/z\n--- a/z\n+++ b/z\n@@ -1 +1 @@\n-x\n+y\n`;
    const got = json({ ...c, diff: c.diff + prose + edit + prose });
    const only = { from: OLD, to: NEW, read: true, tests: 12 };
    expect(got.renamed_out).toEqual([only]);
  });
});

describe('where the old tests are read from', () => {
  it('the file on disk when there is no git', () => {
    const c = noGit(change({ [OLD]: BODY }, { [NEW]: BODY }));
    expect(captured(c)).toEqual(at(OLD));
    expect(json(c).code).toBe(1);
  });

  it('git when the tree on disk is not the one the diff made', () => {
    const c = change({ [OLD]: BODY }, { [NEW]: BODY });
    c.git('checkout', '-q', 'main');
    expect(captured(c)).toEqual(at(OLD));
  });

  it('git alone for its own diff, whatever is not committed', () => {
    const c = change({ [OLD]: BODY }, { [NEW]: BODY });
    fs.appendFileSync(path.join(c.tmp, NEW), "it('later', () => {});\n");
    expect(captured(own(c))).toEqual(at(OLD));
  });

  it('not a base the diff was not taken from', () => {
    const r = repo();
    r.commit({ [OLD]: ["it('before', () => {});", ...BODY] }, 'chore: start');
    r.git('checkout', '-qb', 'topic');
    r.commit({ [OLD]: BODY }, 'test: fewer');
    r.commit({ [NEW]: ['// moved', ...BODY] }, 'refactor: tidy');
    const diff = r.git('diff', 'HEAD~1', 'HEAD');
    expect(diff).toContain('rename from');
    expect(captured({ tmp: r.tmp, diff })).toEqual(at(OLD));
  });

  it('a diff cut off in the rename: git has it whole, the disk does not', () => {
    const c = change(
      { [OLD]: BODY, ...CLOCK },
      { [NEW]: ['// moved', ...BODY.slice(0, -2)], ...CLOCK },
    );
    const diff = c.diff.slice(0, c.diff.lastIndexOf("('t10'")); // mid-line
    expect(captured({ ...c, diff })).toEqual(at(OLD));
    // What the diff shows is enough to alarm; that it is not all is said too.
    const got = json(noGit({ ...c, diff }));
    expect(got).toMatchObject({ code: 1, renamed_out: [{ read: false }] });
  });

  it('git and the disk disagree: the tests of both, and no certainty', () => {
    // The diff is the second commit's alone; the first added a test and a mock.
    const r = repo();
    r.commit({ [OLD]: BODY, ...CLOCK }, 'chore: start');
    r.git('checkout', '-qb', 'topic');
    const more = [
      "vi.mock('./gatekeeper');",
      ...BODY,
      "it('added', () => {});",
    ];
    r.commit({ [OLD]: more, ...CLOCK }, 'test: more');
    r.commit({ [NEW]: more, ...CLOCK }, 'refactor: tidy');
    const diff = r.git('diff', 'HEAD~1', 'HEAD');
    const got = json({ tmp: r.tmp, diff });
    expect(got.captured.map((d: { name: string }) => d.name)).toEqual([
      'added',
      ...NAMES,
    ]);
    expect(got.areas.not_assessed[0].evidence).toContain('may have mocked it');
    expect(got.code).toBe(3);
  });

  it('neither can be read: never a pass', () => {
    const pure = noGit(change({ [OLD]: BODY }, { [NEW]: BODY }));
    fs.rmSync(path.join(pure.tmp, NEW));
    const got = json(pure);
    expect(got).toMatchObject({
      code: 3,
      abstained: true,
      captured: [],
      renamed_out: [{ from: OLD, to: NEW, read: false, tests: 0 }],
    });
    const { text } = run(pure, '--no-write');
    expect(text).toContain(`Cannot read ${OLD} as it was before the diff`);
    expect(text).toContain('0 alarms is not a pass');
  });

  it('a disk that does not match gives only the tests the diff shows', () => {
    const body = [IMPORT, ...REST, ...REST.map((l) => l.replace("'t", "'u"))];
    const c = noGit(
      change({ [OLD]: body, ...CLOCK }, { [NEW]: body.slice(0, -1), ...CLOCK }),
    );
    fs.writeFileSync(path.join(c.tmp, NEW), '// something else\n');
    const got = json(c);
    expect(captured(c)).toEqual(at(OLD, ['u10', 'u11', 'u8', 'u9']));
    const lost = { from: OLD, to: NEW, read: false, tests: 4 };
    expect(got.renamed_out).toEqual([lost]);
    expect(got.code).toBe(3);
  });

  it('nor is a test the diff adds, or a mock it shows, taken as certain', () => {
    const mock = "vi.mock('./gatekeeper');";
    const c = change(
      { [OLD]: [mock, ...BODY], ...CLOCK },
      { [NEW]: ["it('fresh', () => {});", mock, ...BODY], ...CLOCK },
    );
    fs.writeFileSync(path.join(noGit(c).tmp, NEW), '// something else\n');
    const got = json(c);
    expect(captured(c)).toEqual(at(OLD, ['t0']));
    expect(got.areas.not_assessed[0].evidence).toContain('may have mocked it');
  });

  it('a rename whose hunks are missing is not taken for an unedited one', () => {
    const c = change({ [OLD]: BODY }, { [NEW]: BODY.slice(0, -2) });
    const diff = c.diff.slice(0, c.diff.indexOf('--- '));
    expect(diff).toMatch(/similarity index \d\d%/);
    const got = json(noGit({ ...c, diff }));
    expect(got).toMatchObject({ code: 3, renamed_out: [{ read: false }] });
  });

  it('no critical-areas map: a warning, and 0 as every degraded run', () => {
    const c = noGit(change({ [OLD]: BODY }, { [NEW]: BODY }));
    fs.rmSync(path.join(c.tmp, NEW));
    fs.writeFileSync(path.join(c.tmp, 'd.patch'), c.diff);
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((s) => void out.push(s));
    const args = ['--repo', c.tmp, '--diff-file', path.join(c.tmp, 'd.patch')];
    expect(main([...args, '--strict', '--no-write'], NOW)).toBe(0);
    expect(out.join('\n')).toContain('Cannot read');
  });
});

describe('the real CLI and its ledger', () => {
  const cli = (tmp: string, map: string) =>
    spawnSync(
      process.execPath,
      [CLI, '--repo', tmp, '--strict', '--critical-areas', map],
      { encoding: 'utf8', env: { ...process.env, BASE_REF: 'main' } },
    );

  it('writes the old path and the renaming commit, once', () => {
    const c = change({ [OLD]: BODY }, { [NEW]: BODY });
    // A later commit at the new path is not the one that stopped the tests.
    c.commit({ [NEW]: [...BODY, '// later'] }, 'docs: later');
    const map = path.join(c.tmp, '.git', 'areas.json');
    const areas = [{ path: AREA, risk_score: 0.9 }];
    const generated = new Date().toISOString();
    fs.writeFileSync(map, JSON.stringify({ generated, areas }));
    const first = cli(c.tmp, map);
    expect(first.status).toBe(1);
    const ledger = path.join(c.tmp, '.canary', 'quarantine.json');
    const text = fs.readFileSync(ledger, 'utf8');
    const { entries } = JSON.parse(text);
    expect(entries).toHaveLength(12);
    expect(entries[0]).toMatchObject({
      test: 't0',
      file: OLD,
      kind: 'removed',
      commit: c.sha,
      author: 'Ada',
      reason: 'refactor: tidy',
      issue: 'PROJ-7',
    });
    expect(cli(c.tmp, map).status).toBe(1);
    expect(fs.readFileSync(ledger, 'utf8')).toBe(text);
  });
});
