// Unit tests for the shared containment predicate and symlink walk (ADR 0051,
// #1906), and for the content-free error reasons.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  jsonErrorReason,
  systemErrorReason,
} from '../lib/hardening/errors.mjs';
import {
  noLinkWithin,
  physicalWithin,
  realWithin,
  symlinkOnPath,
  within,
  writeFileNoFollow,
} from '../lib/hardening/paths.mjs';

const ROOT = path.resolve('/repo');

describe('within: the one containment predicate', () => {
  it.each([
    ['the root itself', ROOT, true],
    ['a child', path.join(ROOT, 'a', 'b'), true],
    ['a child named ..foo', path.join(ROOT, '..foo'), true],
    ['a path that climbs out', path.join(ROOT, 'a', '..', '..', 'x'), false],
    ['a sibling', path.resolve('/repo-other/x'), false],
    ['a parent', path.resolve('/'), false],
  ])('%s', (_label, p, inside) => {
    expect(within(ROOT, p)).toBe(inside);
  });
});

describe.skipIf(process.platform === 'win32')(
  'writeFileNoFollow (CWE-59)',
  () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nofollow-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('writes a new file and replaces an existing one', () => {
      const f = path.join(dir, 'out.json');
      writeFileNoFollow(f, 'one\n');
      writeFileNoFollow(f, 'two\n');
      expect(fs.readFileSync(f, 'utf8')).toBe('two\n');
      expect(fs.readdirSync(dir)).toEqual(['out.json']);
    });

    it('refuses a dangling link and creates nothing at its target', () => {
      const target = path.join(dir, 'target.json');
      const link = path.join(dir, 'out.json');
      fs.symlinkSync(target, link);
      expect(() => writeFileNoFollow(link, 'x')).toThrow(
        /refusing to write through a symlink/,
      );
      expect(fs.existsSync(target)).toBe(false);
      expect(fs.readdirSync(dir)).toEqual(['out.json']);
    });

    it('refuses a live link and leaves its target alone', () => {
      const target = path.join(dir, 'target.json');
      fs.writeFileSync(target, 'keep');
      const link = path.join(dir, 'out.json');
      fs.symlinkSync(target, link);
      expect(() => writeFileNoFollow(link, 'x')).toThrow(/symlink/);
      expect(fs.readFileSync(target, 'utf8')).toBe('keep');
    });
  },
);

describe.skipIf(process.platform === 'win32')(
  'physicalWithin: the path the OS will walk',
  () => {
    let root: string;
    let outside: string;
    beforeEach(() => {
      root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'phys-r-')));
      outside = fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), 'phys-o-')),
      );
    });
    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    });

    it('a plain path is itself, with no link', () => {
      expect(physicalWithin(root, path.join(root, 'a', 'b.json'))).toEqual({
        path: path.join(root, 'a', 'b.json'),
        link: null,
      });
    });

    it('names a link inside the root that a lexical link/.. would fold away', () => {
      fs.mkdirSync(path.join(outside, 'deep'));
      fs.symlinkSync(path.join(outside, 'deep'), path.join(root, 'link'));
      const r = physicalWithin(root, `${root}/link/../q.json`);
      expect(r.link).toBe(path.join(root, 'link'));
    });

    it('folds link/.. physically, not lexically', () => {
      fs.mkdirSync(path.join(outside, 'a', 'deep'), { recursive: true });
      const al = path.join(root, '..', path.basename(outside), 'al');
      fs.symlinkSync(path.join(outside, 'a', 'deep'), al);
      // Lexically `al/..` is `outside`; the OS lands in `outside/a`.
      expect(physicalWithin(root, `${al}/../q.json`)).toEqual({
        path: path.join(outside, 'a', 'q.json'),
        link: null,
      });
    });

    it('names a dangling link inside the root', () => {
      fs.symlinkSync(path.join(outside, 'gone'), path.join(root, 'q.json'));
      expect(physicalWithin(root, path.join(root, 'q.json')).link).toBe(
        path.join(root, 'q.json'),
      );
    });

    it('follows a link outside the root without naming it', () => {
      const alias = path.join(outside, 'alias');
      fs.symlinkSync(root, alias);
      expect(physicalWithin(root, path.join(alias, 'q.json'))).toEqual({
        path: path.join(root, 'q.json'),
        link: null,
      });
    });

    // A chain is expanded one hop at a time: jumping to the realpath of the
    // first link would skip a link in the middle of the chain that sits inside
    // the root.
    it('names a link inside the root in the middle of an absolute chain', () => {
      fs.mkdirSync(path.join(outside, 'loot'));
      fs.symlinkSync(path.join(outside, 'loot'), path.join(root, '.canary'));
      const alias = path.join(outside, 'alias');
      fs.symlinkSync(path.join(root, '.canary'), alias);
      expect(physicalWithin(root, path.join(alias, 'q.json')).link).toBe(
        path.join(root, '.canary'),
      );
    });

    it('names a link inside the root in the middle of a relative chain', () => {
      fs.mkdirSync(path.join(outside, 'loot'));
      const back = path.relative(outside, root);
      fs.symlinkSync(path.join(back, 'mid'), path.join(outside, 'start'));
      fs.symlinkSync(
        path.join(path.relative(root, outside), 'loot'),
        path.join(root, 'mid'),
      );
      expect(
        physicalWithin(root, path.join(outside, 'start', 'q.json')).link,
      ).toBe(path.join(root, 'mid'));
    });

    it('noLinkWithin returns the physical path, or refuses a link inside', () => {
      fs.symlinkSync(outside, path.join(root, 'out'));
      expect(noLinkWithin(root, path.join(root, 'a.json'))).toBe(
        path.join(root, 'a.json'),
      );
      expect(() =>
        noLinkWithin(root, path.join(root, 'out', 'a.json')),
      ).toThrow(/symlink inside the repository/);
      const gone = path.join(root, 'no-such-repo');
      expect(noLinkWithin(gone, path.join(gone, 'a.json'))).toBe(
        path.join(gone, 'a.json'),
      );
    });

    it('stops a link loop at the hop limit', () => {
      fs.symlinkSync(path.join(outside, 'l2'), path.join(outside, 'l1'));
      fs.symlinkSync(path.join(outside, 'l1'), path.join(outside, 'l2'));
      expect(() =>
        physicalWithin(root, path.join(outside, 'l1', 'q.json')),
      ).toThrow(/ELOOP/);
    });
  },
);

describe('symlinkOnPath and realWithin', () => {
  let tmp: string;
  let root: string;

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harden-')));
    root = path.join(tmp, 'root');
    fs.mkdirSync(path.join(root, 'dir'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dir', 'f.txt'), 'x');
    fs.writeFileSync(path.join(tmp, 'secret.txt'), 's');
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('is false for a path with no link on it', () => {
    expect(symlinkOnPath(root, path.join('dir', 'f.txt'))).toBe(false);
  });

  it('is null for a path that does not exist', () => {
    expect(symlinkOnPath(root, path.join('dir', 'gone', 'f.txt'))).toBeNull();
  });

  it('catches a symlinked file', () => {
    fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(root, 'link.txt'));
    expect(symlinkOnPath(root, 'link.txt')).toBe(true);
  });

  it('catches a symlinked parent directory, not only the leaf', () => {
    fs.symlinkSync(tmp, path.join(root, 'up'));
    expect(symlinkOnPath(root, path.join('up', 'secret.txt'))).toBe(true);
  });

  it('realWithin follows links and judges where they land', () => {
    fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(root, 'out.txt'));
    fs.symlinkSync(path.join(root, 'dir'), path.join(root, 'in'));
    expect(realWithin(root, path.join(root, 'out.txt'))).toBe(false);
    expect(realWithin(root, path.join(root, 'in', 'f.txt'))).toBe(true);
  });
});

describe('content-free error reasons', () => {
  const parseError = (text: string) => {
    try {
      JSON.parse(text);
    } catch (exc) {
      return exc;
    }
    throw new Error('expected a parse failure');
  };

  it('names the error and position and quotes none of the input', () => {
    const reason = jsonErrorReason(parseError('{"SECRET": 1,}'));
    expect(reason).toMatch(/^not valid JSON: SyntaxError at position \d+$/);
    expect(reason).not.toContain('SECRET');
  });

  it('says so when the parser gave no position', () => {
    expect(jsonErrorReason(new SyntaxError('Unexpected end SECRET'))).toBe(
      'not valid JSON: SyntaxError (no position given)',
    );
  });

  it('survives a non-error throw', () => {
    expect(jsonErrorReason(undefined)).toBe(
      'not valid JSON: Error (no position given)',
    );
  });

  it('reports a filesystem error by its code, then its name, never its message', () => {
    const enoent = Object.assign(new Error('open /secret/path'), {
      code: 'ENOENT',
    });
    expect(systemErrorReason(enoent)).toBe('ENOENT');
    expect(systemErrorReason(new TypeError('bad /secret'))).toBe('TypeError');
    expect(systemErrorReason(null)).toBe('Error');
  });
});
