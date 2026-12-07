/**
 * Drift guard: the engine's scanner baseline must read and write exactly as
 * the skills' does (#1322).
 *
 * `src/core/scan-baseline.ts` is a port of `agents/skills/lib/scan-baseline.mjs`
 * -- the skills ship without the engine, and the engine is compiled
 * TypeScript, so neither can import the other. The point of the feature is ONE
 * file format and ONE comparison across `vacuity-check`, canary-savant and
 * canary-blackhawk; two copies that drifted would make that a claim rather
 * than a property. So a shared corpus runs through both and must produce the
 * same bytes, the same comparison and the same verdict on every malformed file.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { runBaseline } from '../src/core/scan-baseline-run.js';
import * as engine from '../src/core/scan-baseline.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

type Id = { file: string; rule: string; anchor: string };
type Port = Pick<
  typeof engine,
  | 'identityOf'
  | 'buildBaseline'
  | 'serializeBaseline'
  | 'parseBaseline'
  | 'compareBaseline'
>;

const skill = (await import(
  pathToFileURL(join(REPO_ROOT, 'agents/skills/lib/scan-baseline.mjs')).href
)) as Port;

const RAW: Id[] = [
  { file: 'tests/b.test.ts', rule: 'VAC-001', anchor: 'proves  nothing' },
  { file: './tests/a.test.ts', rule: 'VAC-002', anchor: '\tsaves\n it ' },
  { file: 'tests/a.test.ts', rule: 'VAC-002', anchor: 'saves it' },
  { file: 'tests/a.test.ts', rule: 'VAC-001', anchor: 'Zeta' },
  { file: 'tests/a.test.ts', rule: 'VAC-001', anchor: 'alpha' },
  { file: 'tests/ü.test.ts', rule: 'VAC-005', anchor: 'é' },
];
const ids = (port: Port) => RAW.map((f) => port.identityOf(f, '/repo'));

const MALFORMED = [
  '',
  '{',
  '[]',
  'null',
  JSON.stringify({ schemaVersion: 2, tool: 't', findings: [] }),
  JSON.stringify({ schemaVersion: 1, tool: 'other', findings: [] }),
  JSON.stringify({ schemaVersion: 1, tool: 't', findings: {} }),
  JSON.stringify({ schemaVersion: 1, tool: 't', findings: [null] }),
  JSON.stringify({
    schemaVersion: 1,
    tool: 't',
    findings: [{ file: 'f', rule: 'R', anchor: 'x', count: 1.5 }],
  }),
  JSON.stringify({
    schemaVersion: 1,
    tool: 't',
    findings: [
      { file: 'f', rule: 'R', anchor: 'x', count: 1 },
      { file: 'f', rule: 'R', anchor: 'x', count: 2 },
    ],
  }),
];

describe('scan-baseline: engine port vs skills lib', () => {
  it('derives the same identities', () => {
    expect(ids(engine)).toEqual(ids(skill));
  });

  it('serializes the same bytes', () => {
    const e = engine.serializeBaseline(engine.buildBaseline('t', ids(engine)));
    const s = skill.serializeBaseline(skill.buildBaseline('t', ids(skill)));
    expect(e).toBe(s);
    // Planted positive: the corpus really collapses a duplicate into count 2.
    expect(e).toContain('"count": 2');
  });

  it('compares the same way, multiset included', () => {
    const base = engine.buildBaseline('t', ids(engine).slice(0, 4));
    const head = [...ids(engine).slice(2), ids(engine)[2]!];
    const e = engine.compareBaseline(base, head);
    expect(skill.compareBaseline(base, head)).toEqual(e);
    expect(e.newCount).toBeGreaterThan(0);
    expect(e.fixedCount).toBeGreaterThan(0);
  });

  it.each(MALFORMED)('rejects the same malformed file: %s', (text) => {
    const e = engine.parseBaseline(text, 't');
    const s = skill.parseBaseline(text, 't');
    expect(e.error).toBeTruthy();
    expect(Boolean(s.error)).toBe(true);
    expect(e.baseline).toBeUndefined();
    expect(s.baseline).toBeUndefined();
  });

  it('parses a round-tripped file to the same baseline', () => {
    const text = engine.serializeBaseline(
      engine.buildBaseline('t', ids(engine)),
    );
    expect(engine.parseBaseline(text, 't')).toEqual(
      skill.parseBaseline(text, 't'),
    );
  });
});

// The run modules key a finding's file against a root found from the baseline
// file (#1801), and the two ports must find the same root and the same key.
type SkillRun = {
  skillBaseline: (
    tool: string,
    opts: { updateBaseline: string },
    result: {
      filesScanned: number;
      findings: Array<{ file: string; ruleId: string; snippet: string }>;
    },
  ) => unknown;
};
const skillRun = (await import(
  pathToFileURL(join(REPO_ROOT, 'agents/skills/lib/scan-baseline-run.mjs')).href
)) as SkillRun;

describe('scan-baseline-run: engine port vs skills lib keying', () => {
  let tmp = '';
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'bl-parity-')));
    mkdirSync(join(tmp, 'pkg', 'tests'), { recursive: true });
    mkdirSync(join(tmp, 'pkg', '.canary'), { recursive: true });
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const keysBoth = (files: string[]): [string[], string[]] => {
    const e = join(tmp, 'pkg', '.canary', 'engine.json');
    const s = join(tmp, 'pkg', '.canary', 'skill.json');
    const raw = files.map((file) => ({ file, rule: 'R', anchor: 'x' }));
    runBaseline('t', { updateBaseline: e }, files.length, raw);
    skillRun.skillBaseline(
      't',
      { updateBaseline: s },
      {
        filesScanned: files.length,
        findings: raw.map((f) => ({ ...f, ruleId: f.rule, snippet: f.anchor })),
      },
    );
    const keys = (p: string) =>
      (
        JSON.parse(readFileSync(p, 'utf-8')) as {
          findings: Array<{ file: string }>;
        }
      ).findings.map((f) => f.file);
    return [keys(e), keys(s)];
  };

  it.each([
    ['a .git directory', () => mkdirSync(join(tmp, '.git')), 'pkg/tests/a.ts'],
    [
      'a .git file (worktree)',
      () => writeFileSync(join(tmp, '.git'), 'gitdir: /elsewhere\n'),
      'pkg/tests/a.ts',
    ],
    ['no repository', () => undefined, '../tests/a.ts'],
  ])('keys the same from %s', (_name, setup, key) => {
    setup();
    const [e, s] = keysBoth([join(tmp, 'pkg', 'tests', 'a.ts')]);
    expect(e).toEqual([key]);
    expect(s).toEqual(e);
  });

  it('keys a path through an outside symlink outside the root, in both', () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, 'pkg', 'tests', 'a.ts'), '');
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'bl-out-')));
    try {
      symlinkSync(join(tmp, 'pkg', 'tests'), join(outside, 'link'), 'dir');
      const [e, s] = keysBoth([join(outside, 'link', 'a.ts')]);
      // Keyed by the path as given, never remapped onto pkg/tests/a.ts.
      expect(e[0]).toMatch(/^\.\.\/.*\/link\/a\.ts$/);
      expect(s).toEqual(e);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

// The key root may be reached through a symlink (a linked checkout; macOS
// /var vs /private/var). A finding under the root's REAL path is keyed against
// that real path; anything else is keyed against the root as given. The real
// repo sits deeper than the link, so keying against the wrong base yields a
// different key -- when root and realRoot coincide every choice looks alike.
describe('scan-baseline-run: a symlinked key root', () => {
  let tmp = '';
  let link = '';
  let repo = '';
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'bl-root-')));
    repo = join(tmp, 'deep', 'er', 'repo');
    link = join(tmp, 'link');
    mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(join(repo, '.canary'));
    symlinkSync(repo, link, 'junction');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const keyOf = (file: string): string => {
    const bl = join(link, '.canary', 'bl.json');
    const r = runBaseline('t', { updateBaseline: bl }, 1, [
      { file, rule: 'R', anchor: 'x' },
    ]);
    expect(r?.verdict).toBe('written');
    return r!.cmp!.new.map((e) => e.file)[0]!;
  };

  it.each([
    ['the root as given', () => join(link, 'tests', 'a.ts'), 'tests/a.ts'],
    ['the real root', () => join(repo, 'tests', 'a.ts'), 'tests/a.ts'],
    ['a dot-dot-named file', () => join(repo, '..weird.ts'), '..weird.ts'],
  ])('keys a finding under %s root-relative', (_n, file, key) => {
    expect(keyOf(file())).toBe(key);
  });

  it.each([
    [
      'a sibling tree',
      () => join(tmp, 'elsewhere', 'x.ts'),
      '../elsewhere/x.ts',
    ],
    [
      'a name-prefixed sibling of the real root',
      () => join(tmp, 'deep', 'er', 'repo-other', 'x.ts'),
      '../deep/er/repo-other/x.ts',
    ],
    [
      'the parent of the real root',
      () => join(tmp, 'deep', 'er'),
      '../deep/er',
    ],
    ['the real root itself', () => repo, '../deep/er/repo'],
  ])('keys %s against the root as given, not the real root', (_n, f, key) => {
    expect(keyOf(f())).toBe(key);
  });

  it('keys a finding in a different absolute tree against the root', () => {
    const other = realpathSync(mkdtempSync(join(tmpdir(), 'bl-other-')));
    try {
      const key = keyOf(join(other, 'x.ts'));
      expect(key).toBe(`../../${basename(other)}/x.ts`);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});

// A key root that does not exist cannot be realpath'd; it is used as given.
// Only an abstaining update run reaches this: with findings to write, the
// write itself would fail on the missing directory.
it('scan-baseline-run: keys against a key root that does not exist', () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'bl-gone-')));
  try {
    const bl = join(tmp, 'missing', 'dir', 'bl.json');
    const outside = join(tmp, 'elsewhere', 'x.ts');
    const r = runBaseline('t', { updateBaseline: bl }, 0, [
      { file: outside, rule: 'R', anchor: 'x' },
    ]);
    expect(r?.exitCode).toBe(EXIT_ABSTAINED);
    expect(r?.cmp?.new.map((e) => e.file)).toEqual(['../../elsewhere/x.ts']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
