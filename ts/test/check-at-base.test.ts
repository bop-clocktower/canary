/**
 * How `canary check --base` decides a finding in a changed file was already
 * there: the detector scans the base copy of that file. When that scan can't
 * happen, every finding stays new and the report says why.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { alreadyThere, baseTree } from '../src/check/at-base.js';
import type { Changes } from '../src/check/changes.js';
import { runCheck } from '../src/check/run.js';
import type { Detector, DetectorFinding } from '../src/check/types.js';
import { mkTmp, rmTmp } from './canary-cli-testkit.js';
import { useQuietFixtureGit } from './git-fixture-testkit.js';

useQuietFixtureGit();

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

function git(...args: string[]): void {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  execFileSync('git', ['-C', root, ...id, ...args], { stdio: 'ignore' });
}

/** `main` has `tests/a.test.ts`; the branch `pr` edits it. */
function repo(): string {
  const file = join(root, 'tests/a.test.ts');
  mkdirSync(join(root, 'tests'));
  git('init', '-q', '-b', 'main');
  writeFileSync(file, 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('checkout', '-qb', 'pr');
  writeFileSync(file, 'one\ntwo\n');
  return file;
}

const finding = (file: string, anchor: string): DetectorFinding => ({
  file,
  line: 1,
  rule: 'R1',
  anchor,
  problem: 'p',
  why: 'w',
  fix: 'f',
});

/** One finding per line of each file it is given. */
const perLine = (run: (path: string) => string[]): Detector => ({
  name: 'lines',
  unit: 'test file',
  run(path) {
    const files = path.endsWith('.ts')
      ? [path]
      : [join(path, 'tests/a.test.ts')];
    return {
      checked: 1,
      findings: files.flatMap((f) => run(f).map((a) => finding(f, a))),
      skipped: [],
      notScanned: [],
    };
  },
});

const check = (detector: Detector) =>
  runCheck({
    path: root,
    cwd: root,
    detectors: [detector],
    baselines: [],
    base: 'main',
  });

describe('a base copy that can be scanned', () => {
  it('marks what the base had as older and the rest as new', () => {
    const file = repo();
    const report = check(
      perLine((f) => (f === file ? ['one', 'two'] : ['one'])),
    );
    expect(report.findings.map((f) => [f.anchor, f.status])).toEqual([
      ['one', 'older'],
      ['two', 'new'],
    ]);
    expect(report.detectors[0]?.notes).toEqual([]);
  });
});

describe('a base copy that cannot be scanned', () => {
  it('keeps every finding new and says why', () => {
    const file = repo();
    const report = check(
      perLine((f) => {
        if (f !== file) throw new Error('boom');
        return ['one'];
      }),
    );
    expect(report.findings.map((f) => f.status)).toEqual(['new']);
    expect(report.detectors[0]?.notes.join(' ')).toMatch(
      /couldn't scan the files at the base \(boom\)/,
    );
  });

  it('throws when the base tree could not be laid out', () => {
    const changes = {
      fromTop: () => 'tests/a.test.ts',
      sketchBase: () => false,
    } as unknown as Changes;
    let tries = 0;
    changes.sketchBase = () => {
      tries += 1;
      return false;
    };
    const tree = baseTree(changes);
    try {
      expect(() => tree.copyOf('/x/tests/a.test.ts')).toThrow(/git could not/);
      expect(() => tree.copyOf('/x/tests/a.test.ts')).toThrow(/git could not/);
      expect(tries).toBe(1);
    } finally {
      tree.close();
    }
  });

  it('treats a detector error on the base copy as a failed scan', () => {
    const detector: Detector = {
      name: 'half',
      unit: 'test',
      run: () => ({
        checked: 1,
        findings: [],
        skipped: [],
        notScanned: [],
        error: 'half done',
      }),
    };
    const base = {
      copyOf: (f: string) => f,
      addedLines: () => ({ at: new Set<number>(), texts: [] }),
      close: () => {},
    };
    expect(() => alreadyThere(detector, [finding('/a', 'x')], base)).toThrow(
      'half done',
    );
  });
});

describe('a file that is new in the change', () => {
  it('has no base copy, so its findings are new', () => {
    repo();
    const added = join(root, 'tests/b.test.ts');
    writeFileSync(added, 'x\n');
    const tree = baseTree({
      fromTop: () => 'tests/b.test.ts',
      sketchBase: () => true,
    } as unknown as Changes);
    try {
      expect(tree.copyOf(added)).toBeNull();
    } finally {
      tree.close();
    }
  });
});
