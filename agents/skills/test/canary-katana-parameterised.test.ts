// #2126: `it.each` and the other parameterised forms, and a title on its own
// line, are tests like any other: gone is recorded, reformatted is not.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';
import { findDeletions } from '../claude-code/katana/scripts/diffscan.mjs';
import { planLift } from '../claude-code/unquarantine/scripts/lift.mjs';
import {
  locate,
  readSource,
} from '../claude-code/unquarantine/scripts/markers.mjs';
import { scanSuite } from '../claude-code/unquarantine/scripts/scan.mjs';

const FILE = 'src/flow.test.ts';
const AREA = 'src/gatekeeper.ts';
const NOW = { now: () => new Date('2026-07-21T00:00:00Z') };
const HEAD = "import { g } from './gatekeeper';\n\n";
const PLAIN = "it('plain', () => {\n  expect(g(1)).toBe(1);\n});\n";
const PAD = Array.from({ length: 12 }, (_, i) => `// filler ${i}\n`).join('');

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

interface Change {
  tmp: string;
  diff: string;
}

/** `file` goes from `before` to `after` (null: deleted) on a branch. */
function change(before: string, after: string | null, context = 3, to = FILE) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-each-'));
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
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), text);
  };
  git('init', '-q', '-b', 'main');
  write(FILE, HEAD + before);
  write('src/clock.test.ts', "it('ticks', () => {});\n");
  git('add', '-A');
  git('commit', '-qm', 'one');
  git('checkout', '-qb', 'topic');
  if (after === null || to !== FILE) fs.rmSync(path.join(tmp, FILE));
  if (after !== null) write(to, HEAD + after);
  git('add', '-A');
  git('commit', '-qm', 'two');
  return { tmp, diff: git('diff', '-M', `-U${context}`, 'main', 'HEAD') };
}

function run(c: Change, ...flags: string[]) {
  const git = path.join(c.tmp, '.git');
  const dir = fs.existsSync(git) ? git : c.tmp;
  const map = path.join(dir, 'areas.json');
  const areas = [{ path: AREA, risk_score: 0.9 }];
  const generated = '2026-07-20T00:00:00Z';
  fs.writeFileSync(map, JSON.stringify({ generated, areas }));
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((l) => void out.push(String(l)));
  const base = ['--repo', c.tmp, '--strict', '--no-write', ...flags];
  const code = main([...base, '--critical-areas', map], NOW);
  vi.restoreAllMocks();
  return { code, text: out.join('\n') };
}
const parse = (r: { code: number; text: string }) => ({
  code: r.code,
  ...JSON.parse(r.text),
});
/** Katana's own diff. */
const own = (c: Change) => parse(run(c, '--json'));
const fromFile = (c: Change, ...flags: string[]) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kd-')), 'd');
  tmps.push(path.dirname(file));
  fs.writeFileSync(file, c.diff);
  return run(c, '--diff-file', file, ...flags);
};
type Row = { name: string; kind: string; line: number; marker: string };
const names = (doc: { captured: Row[] }) =>
  doc.captured.map((d) => `${d.name} ${d.kind}`);
/** What own diff, `--diff-file`, and the diff alone all say. */
function rows(before: string, after: string | null, context = 3) {
  const c = change(before, after, context);
  const got = names(own(c));
  expect(names(parse(fromFile(c, '--json')))).toEqual(got);
  return got;
}
const alone = (c: Change) =>
  findDeletions(c.diff).map((d) => `${d.name} ${d.kind}`);

const body = '(a, b) => {\n  expect(g(a)).toBe(b);\n});\n';
const LONG = 'has a long title that prettier moved onto its own line';
const FORMS: [string, string, string][] = [
  ['an array', `it.each([[1, 2]])('adds %s', ${body}`, 'adds %s'],
  [
    'rows on their own lines',
    `test.each([\n  [1, ')'],\n  [3, 4], // (\n])('adds %s', ${body}`,
    'adds %s',
  ],
  ['a variable', `it.each(cases)('adds %s', ${body}`, 'adds %s'],
  ['a call', `it.each(cases(1).map((c) => c))('adds', ${body}`, 'adds'],
  [
    'a tagged template',
    `it.each\`\n  a    | b\n  \${1} | \${")\`("}\n\`('adds $a', ${body}`,
    'adds $a',
  ],
  ['.for', `test.for([[1, 2]])('adds %s', ${body}`, 'adds %s'],
  [
    'type arguments',
    `it.each<[a: number, f: () => void]>([[1, f]])('adds', ${body}`,
    'adds',
  ],
  [
    'a function type that returns one',
    `it.each<() => (a: string) => void>([f])('adds', ${body}`,
    'adds',
  ],
  ['skipIf, not parameterised', `it.skipIf(ci())('adds', ${body}`, 'adds'],
  ['.only', `it.only.each([[1, 2]])('adds', ${body}`, 'adds'],
  ['.skip', `it.skip.each([[1, 2]])('adds', ${body}`, 'adds'],
  ['.concurrent', `it.concurrent.each([[1, 2]])('adds', ${body}`, 'adds'],
  ['.failing', `it.failing.each([[1, 2]])('adds', ${body}`, 'adds'],
  [
    'two modifiers',
    `test.concurrent.only.each([1])(\n  'adds',\n  ${body}`,
    'adds',
  ],
  ['skipIf', `it.skipIf(ci()).each([[1, 2]])('adds', ${body}`, 'adds'],
  ['a suite', `describe.each([1, 2])('suite %s', (n) => {});\n`, 'suite %s'],
  ['a wrapped title', `it(\n  '${LONG}',\n  ${body}`, LONG],
  ['a wrapped template title', `it(\n  \`${LONG}\`,\n  ${body}`, LONG],
  ['a comment before the title', `it(\n  // why\n  'adds',\n  ${body}`, 'adds'],
  [
    'a wrapped title on .concurrent.only',
    `it.concurrent.only('adds', ${body}`,
    'adds',
  ],
];

describe.each(FORMS)('%s', (_form, code, name) => {
  it('is recorded when it goes, wherever it goes from', () => {
    const want = [`${name} removed`];
    expect(rows(PLAIN + code, PLAIN)).toEqual(want);
    const c = change(code, null);
    expect(own(c)).toMatchObject({
      code: 1,
      captured: [{ name, kind: 'removed', file: FILE, line: 3 }],
    });
    expect(alone(c)).toEqual(want);
    expect(alone(change(PLAIN + code, PLAIN))).toEqual(want);
    // Out of the tests, edited or not (#2120).
    for (const [text, more] of [
      [code + PAD, []],
      [PAD, []],
    ] as const)
      expect(names(own(change(code + PAD, text, 3, 'src/flow.ts')))).toEqual([
        ...want,
        ...more,
      ]);
  });

  it('is not when its body changes, or the line above it goes', () => {
    const edited = code.replace('toBe(b)', 'toEqual(b)').replace('{}', '{ n }');
    expect(rows(code + PLAIN, edited + PLAIN)).toEqual([]);
    expect(rows(`// note\n${code}`, code, 0)).toEqual([]);
  });
});

describe('an edit that keeps the test records nothing', () => {
  const each = (table: string, args = '(a, b)', title = "'adds %s'") =>
    `it.each(${table})(${title}, ${args} => {\n  expect(g(a)).toBe(b);\n});\n`;
  const long = `[\n${PAD.replace(/\/\/ filler (\d+)/g, '  [$1, $1],')}]`;
  const quiet = (before: string, after: string) => {
    for (const context of [0, 1, 3]) {
      const c = change(before + PLAIN, after + PLAIN, context);
      expect(names(own(c))).toEqual([]);
      expect(alone(c)).toEqual([]);
      // Nor is it a diff katana could not read.
      expect(own(c).code).toBe(0);
      fs.rmSync(path.join(c.tmp, '.git'), { recursive: true });
      fs.rmSync(path.join(c.tmp, FILE));
      expect(parse(fromFile(c, '--json')).code).toBe(0);
    }
  };

  it('a table: one row removed, added, or all of it moved to a variable', () => {
    quiet(each(long), each(long.replace('  [5, 5],\n', '')));
    quiet(each(long), each(long.replace('  [0, 0],\n', '')));
    quiet(each(long), each(long.replace('  [11, 11],\n', '  [12, 1],\n')));
    const [flat, tall] = ['[[1, 1], [2, 2]]', '[\n  [1, 1],\n  [2, 2],\n]'];
    quiet(each(flat), each(tall));
    quiet(each(tall), each(flat));
  });

  it('a renamed parameter, where the hunk does not show the call', () => {
    quiet(each(long), each(long, '(x, b)'));
  });

  it('a modifier that runs the test all the same', () => {
    quiet(each(long), each(long).replace('it.each', 'it.concurrent.each'));
  });

  it('a title put on its own line, and back', () => {
    const one = `it('${LONG}', () => {\n  g();\n});\n`;
    const two = `it(\n  '${LONG}',\n  () => {\n    g();\n  },\n);\n`;
    quiet(one, two);
    quiet(two, one);
    quiet(two, two.replace("'has", '// why\n  "has').replace("line'", 'line"'));
  });

  it('a title with an escaped quote, wrapped', () => {
    const one = "it('can\\'t open', () => {\n  g();\n});\n";
    const two = 'it(\n  "can\'t open",\n  () => {\n    g();\n  },\n);\n';
    quiet(one, two);
  });
});

it('a table moved to a variable keeps the test', () => {
  const inline = `it.each([\n  [1, 2],\n  [3, 4],\n])('adds %s', ${body}`;
  const named = `const T = [\n  [1, 2],\n  [3, 4],\n];\nit.each(T)('adds %s', ${body}`;
  expect(rows(inline, named)).toEqual([]);
  expect(rows(named, inline)).toEqual([]);
});

describe('what is only text is no test', () => {
  const inert = [
    `// it.each([1])('gone', f);\n`,
    `/*\nit(\n  'gone',\n  f,\n);\n*/\n`,
    `const fixture = \`\nit.each([1])('gone', f);\n\`;\n`,
    `/re/.test(\n  'gone',\n);\n`,
    `const o = page.it.each;\n`,
    `it.each([1])(title, f);\n`,
  ];
  it.each(inert)('%j', (code) => {
    expect(rows(code + PLAIN, PLAIN)).toEqual([]);
    expect(names(own(change(code, null)))).toEqual([]);
  });
});

describe('a call on a fixture or a loop variable is no test', () => {
  const calls = [
    `await context.request.get('/api/gatekeeper');`,
    `context.log.info('start');`,
    `it.name.startsWith('foo');`,
    `await context.route(\n    '**/api/users/very/long',\n    h,\n  );`,
    `await test.step(\n    'does it',\n    h,\n  );`,
  ];
  const holding = (call: string) =>
    `it('plain', async () => {\n  ${call}\n  expect(g(1)).toBe(1);\n});\n`;
  it.each(calls)('%s', (call) => {
    expect(rows(holding(call), PLAIN)).toEqual([]);
    const c = change(holding(call), PLAIN);
    expect(own(c).code).toBe(0);
    expect(alone(c)).toEqual([]);
  });
  it('nor when its argument changes', () => {
    const get = (url: string) =>
      holding(`await context.request.get('${url}');`);
    expect(rows(get('/api/v1'), get('/api/v2'))).toEqual([]);
  });
});

describe('two tests of one title', () => {
  const suite = (name: string, code: string) =>
    `describe('${name}', () => {\n${code}});\n`;
  const code = `it.each([1])('adds', ${body}`;
  it('losing one is recorded', () => {
    const both = suite('a', code) + suite('b', code);
    const one = suite('a', code) + suite('b', '');
    expect(rows(both, one)).toEqual(['adds removed']);
    expect(rows(one, both)).toEqual([]);
  });

  /** The 1-based line of the nth line with `part`, below HEAD. */
  const at = (text: string, part: string, nth: number) => {
    const all = (HEAD + text).split('\n');
    return all.flatMap((l, i) => (l.includes(part) ? [i + 1] : []))[nth];
  };
  /** The lines of the rows for `adds`: own diff, --diff-file, the diff alone. */
  const lines = (before: string, after: string, context = 3) => {
    const c = change(before, after, context);
    return [
      own(c).captured,
      parse(fromFile(c, '--json')).captured,
      findDeletions(c.diff),
    ].map((found: Row[]) =>
      found.filter((d) => d.name === 'adds').map((d) => d.line),
    );
  };
  const thrice = (n: number) => [[n], [n], [n]];

  it('the line is that of the one that went', () => {
    const both = suite('a', code) + PAD + suite('b', code);
    const second = at(both, 'it.each', 1);
    expect(second).toBeGreaterThan(at(both, 'it.each', 0));
    for (const context of [0, 3, 30]) {
      expect(lines(both, suite('a', code) + PAD, context)).toEqual(
        thrice(second),
      );
      expect(lines(both, PAD + suite('b', code), context)).toEqual(
        thrice(at(both, 'it.each', 0)),
      );
    }
  });

  it('even when the diff also edits the one that stays', () => {
    const both = suite('a', code) + PAD + suite('b', code);
    const edited = suite('a', code.replace('[1]', '[1, 2]')) + PAD;
    expect(lines(both, edited)).toEqual(thrice(at(both, 'it.each', 1)));
  });

  it('a new skip has its own line, not that of an old one', () => {
    const skip = code.replace('it.each', 'it.skip.each');
    const before = suite('a', code) + PAD + suite('b', skip);
    const after = suite('a', skip) + PAD + suite('b', skip);
    expect(lines(before, after, 30)).toEqual(
      thrice(at(after, 'it.skip.each', 0)),
    );
  });
});

describe('a skip that arrives', () => {
  const each = `it.each([\n  [1, 2],\n])('adds %s', ${body}`;
  const wrapped = `it(\n  '${LONG}',\n  ${body}`;
  it.each([
    [each, 'it.each', 'it.skip.each', 'adds %s', 'it.skip'],
    [each, 'it.each', 'it.concurrent.skip.each', 'adds %s', 'it.skip'],
    [each, 'it.each', 'it.only.each', 'adds %s', 'it.only'],
    [each, 'it.each', 'xit.each', 'adds %s', 'xit'],
    [wrapped, 'it(', 'it.skip(', LONG, 'it.skip'],
    [wrapped, 'it(', 'test.fixme(', LONG, 'test.fixme'],
    [wrapped, 'it(', 'test.describe.skip(', LONG, 'describe.skip'],
    [wrapped, 'it(', 'it.skip.concurrent(', LONG, 'it.skip'],
  ])('%#: %s to %s', (code, from, to, name, marker) => {
    const c = change(PLAIN + code, PLAIN + code.replace(from, to));
    const want = [{ name, marker, kind: 'skipped', line: 6 }];
    expect(own(c).captured).toMatchObject(want);
    expect(findDeletions(c.diff)).toMatchObject(want);
    // Already there, it is not news.
    const now = code.replace(from, to);
    expect(rows(now + PLAIN, now.replace('toBe', 'toEqual') + PLAIN)).toEqual(
      [],
    );
    expect(rows(now + PLAIN, code + PLAIN)).toEqual([]);
  });

  it('reformatting a skipped title onto its own line is not a new skip', () => {
    const one = `it.skip('${LONG}', () => {\n  g();\n});\n`;
    const two = `it.skip(\n  '${LONG}',\n  () => {\n    g();\n  },\n);\n`;
    expect(rows(one, two)).toEqual([]);
  });
});

describe('a diff with nothing to check it against', () => {
  const lone = (c: Change) => {
    fs.rmSync(path.join(c.tmp, '.git'), { recursive: true });
    fs.rmSync(path.join(c.tmp, FILE), { force: true });
    return fromFile(c, '--json');
  };
  const rowsOf = PAD.replace(/\/\/ filler (\d+)/g, '  [$1, $1],');
  const each = `it.each([\n${rowsOf}])('adds %s', ${body}`;

  it('names a test by the end of its table', () => {
    const plainly = `it('adds', ${body}`;
    const c = change(PLAIN + each, PLAIN + plainly);
    expect(names(parse(lone(c)))).toEqual(['adds %s removed']);
  });

  it('says so when the diff takes a test and does not show its title', () => {
    const c = change(each, each.replace('it.each([', 'const T = keep(['), 1);
    expect(names(own(c))).toEqual(['adds %s removed']);
    const got = parse(lone(c));
    expect(got).toMatchObject({ code: 3, malformed_files: [FILE] });
    expect(fromFile(c).text).toContain('without its title');
  });
});

it('a base or a disk that has moved on: either text can show the loss', () => {
  // The table is inside the hunk and the title is not.
  const rowsOf = PAD.replace(/\/\/ filler (\d+)/g, '  [$1, $1],');
  const each = `it.each([\n${rowsOf}])('adds %s', ${body}`;
  const c = change(each, each.replace('it.each([', 'const T = keep(['), 1);
  fs.appendFileSync(path.join(c.tmp, FILE), '// later\n');
  expect(names(parse(fromFile(c, '--json')))).toEqual(['adds %s removed']);
  fs.rmSync(path.join(c.tmp, '.git'), { recursive: true });
  expect(names(parse(fromFile(c, '--json')))).toEqual(['adds %s removed']);
});

describe('a series of patches', () => {
  const each = (n: number, args = 'a') =>
    `it.each([${n}])('adds %s', (${args}) => {});\n`;
  const series = (...texts: string[]) => seriesIn(() => {}, 3, ...texts);
  /** `spoil` takes git or the disk away once the patches are written. */
  const seriesIn = (
    spoil: (tmp: string) => void,
    context: number,
    ...texts: string[]
  ) => {
    const c = change(texts[0], texts[1]);
    const git = (...args: string[]) =>
      spawnSync(
        'git',
        ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args],
        { cwd: c.tmp, encoding: 'utf8' },
      ).stdout;
    for (const text of texts.slice(2)) {
      fs.writeFileSync(path.join(c.tmp, FILE), HEAD + text);
      git('commit', '-qam', 'next');
    }
    const range = 'main..HEAD';
    const forms = [
      git('format-patch', `-U${context}`, '--stdout', range),
      git('log', '-p', `-U${context}`, '--reverse', range),
      git('log', '-p', `-U${context}`, range),
    ];
    spoil(c.tmp);
    return forms.map((diff) =>
      names(parse(fromFile({ tmp: c.tmp, diff }, '--json'))),
    );
  };
  const same = (want: string[]) => [want, want, want];

  it('carries the text from patch to patch, from git or from the disk', () => {
    const rowsOf = PAD.replace(/\/\/ filler (\d+)/g, '  [$1, $1],');
    const long = (open: string) => `${open}\n${rowsOf}])('adds %s', ${body}`;
    const a = long('it.each([ // a');
    const b = long('it.each([ // b');
    const gone = long('const T = keep([ // b');
    const later = long('const T = keep([ // c');
    const want = same(['adds %s removed']);
    const noDisk = (tmp: string) => fs.rmSync(path.join(tmp, FILE));
    expect(seriesIn(noDisk, 1, a, b, gone)).toEqual(want);
    const noGit = (tmp: string) =>
      fs.rmSync(path.join(tmp, '.git'), { recursive: true });
    expect(seriesIn(noGit, 1, b, gone, later)).toEqual(want);
  });

  it('edited, then deleted, is gone; deleted, then back, is not', () => {
    const [a, b] = [PLAIN + each(1), PLAIN + each(2)];
    expect(series(a, b, PLAIN)).toEqual(same(['adds %s removed']));
    expect(series(a, PLAIN, b)).toEqual(same([]));
    expect(series(PLAIN, a, PLAIN)).toEqual(same([]));
    // A second one of the title is not a new test (#2120).
    const two = a + `describe('g', () => {\n  ${each(3)}});\n`;
    expect(series(a, two, PLAIN)).toEqual(same(['adds %s removed']));
    expect(series(a, two, a)).toEqual(same([]));
    // Untouched by the first patch, and by the text it shows.
    expect(series(a, `// n\n${a}`, PLAIN)).toEqual(same(['adds %s removed']));
  });
});

describe('--check', () => {
  const check = (code: string) => {
    const c = change(code, code + PLAIN);
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(
      (l) => void out.push(String(l)),
    );
    const ledger = path.join(c.tmp, 'q.json');
    const go = (...args: string[]) => {
      out.length = 0;
      const base = ['--repo', c.tmp, '--ledger', ledger, '--check'];
      return { code: main([...base, ...args]), text: out.join('\n') };
    };
    const doc = JSON.parse(go('--json').text);
    go('--record');
    const after = go();
    vi.restoreAllMocks();
    return { ...doc, after: after.code };
  };

  it.each([
    [`it.skip.each([\n  1,\n])('adds %s', ${body}`, 'adds %s', 'it.skip'],
    [`test.skip.for([1])(\n  'adds',\n  ${body}`, 'adds', 'test.skip'],
    [`xit.each\`a\n\${1}\`('adds', ${body}`, 'adds', 'xit'],
    [`it.concurrent.skip('adds', ${body}`, 'adds', 'it.skip'],
    [`it.skip(\n  '${LONG}',\n  ${body}`, LONG, 'it.skip'],
    [`it.skipIf(true).each([1])('b', ${body}`, 'b', 'it.skipIf(true)'],
  ])('%#: finds one, and --record settles it', (code, test, marker) => {
    const got = check(PLAIN + code);
    expect(got.unledgered).toMatchObject([{ test, marker, line: 6 }]);
    expect([got.skips, got.exempt, got.after]).toEqual([1, 0, 0]);
  });

  it('a focused one fails', () => {
    const got = check(`it.only.each([1])('adds', ${body}`);
    expect(got.focused).toMatchObject([{ test: 'adds', marker: 'it.only' }]);
    expect(got.after).toBe(1);
  });

  it('one that runs, or is only text, does not', () => {
    const got = check(
      `it.each([1])('a', f);\nit.failing.each([1])('b', f);\n` +
        `it.skipIf(ci).each([1])('c', f);\n// it.skip.each([1])('d', f);\n` +
        `const s = "it.skip.each([1])('e', f)";\n`,
    );
    expect([got.skips, got.focused, got.exempt]).toEqual([0, [], 1]);
  });

  it('a mute inside a parameterised test names that test', () => {
    const mute = `test.each([1])('adds', () => {\n  test.skip();\n});\n`;
    expect(check(PLAIN + mute).unledgered).toMatchObject([{ test: 'adds' }]);
  });
});

describe('the rename hint (#1528)', () => {
  const hint = (before: string, after: string) =>
    own(change(before + PLAIN, after + PLAIN)).captured.map(
      (d: Row & { possible_rename?: string }) => [d.name, d.possible_rename],
    );
  it('sees a retitled test of either form', () => {
    const each = (title: string, n = 2) =>
      `it.each([\n  [1, ${n}],\n])('${title}', ${body}`;
    const wrap = (title: string) => `it(\n  '${title}',\n  ${body}`;
    expect(hint(each('old %s'), each('new %s'))).toEqual([
      ['old %s', 'new %s'],
    ]);
    expect(hint(wrap(LONG), wrap(`${LONG} now`))).toEqual([
      [LONG, `${LONG} now`],
    ]);
    // Another table is another test.
    expect(hint(each('old %s'), each('new %s', 3))).toEqual([
      ['old %s', undefined],
    ]);
  });
});

it('a remaining parameterised test covers its area like a plain one', () => {
  const each = (n: number) => `it.each([1])('gatekeeper ${n}', ${body}`;
  const c = change(each(1) + each(2), each(1));
  expect(own(c)).toMatchObject({ code: 0, findings: [] });
});

describe('canary-unquarantine reads the rows', () => {
  const each = `it.skip.each([\n  [1, 2],\n])('adds %s', ${body}`;
  it.each([
    [each, 'adds %s'],
    [`xit.each([1])('adds', ${body}`, 'adds'],
    [`it.skipIf(true).each([1])('adds', ${body}`, 'adds'],
    [`it.skip.concurrent('adds', ${body}`, 'adds'],
    [`it.concurrent.skip(\n  '${LONG}',\n  ${body}`, LONG],
  ])('%#: finds the skip katana recorded, and that it holds', (code, test) => {
    const at = { test, file: FILE, marker: 'it.skip' };
    const parked = change('', code);
    expect(locate(readSource(parked.tmp, FILE), at)).toMatchObject({
      marked: true,
      markerLine: 3,
    });
    expect(scanSuite(parked.tmp).markers).toMatchObject([{ line: 3 }]);
    const live = change('', code.replace(/^x|\.skip(If\(true\))?/, ''));
    expect(locate(readSource(live.tmp, FILE), at)).toMatchObject({
      found: true,
      marked: false,
    });
  });

  it('but does not lift a parameterised one: no run could prove it', () => {
    const at = { markerLine: 1, marker: 'it.skip' };
    const plan = planLift(each.split('\n'), { ...at, test: 'adds %s' }, []);
    expect(plan).toMatchObject({ why: expect.stringContaining('by hand') });
    const test = 'runs it.each([1])';
    const plain = planLift([`it.skip('${test}', f);`], { ...at, test }, []);
    expect(plain).toHaveProperty('edits');
  });
});
