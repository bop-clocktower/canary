/**
 * The write paths never follow a symlink out of the served root (CWE-59/22).
 *
 * `write_test_file`, `init_suite` and `migrate --apply` each create files under
 * a directory the caller names. A path check that resolves only the nearest
 * EXISTING ancestor cannot see a dangling symlink -- `existsSync` follows the
 * link and reports false -- so the link's own name was re-joined as a
 * not-yet-created tail, the check passed, and the write then followed the link
 * to wherever it pointed. Each case below plants a link inside the root that
 * points outside it and asserts two outcomes: the call is refused with an
 * error naming the link, and nothing lands outside. Each surface keeps a
 * positive control so a guard that refuses everything cannot pass.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { DEPLOY_MANIFEST_NAME, HarnessMigrator } from '../src/core/migrator.js';
import { Scaffolder } from '../src/core/scaffolder.js';
import { initSuiteImpl, writeTestFileImpl } from '../src/mcp-server.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// Creating a symlink on Windows needs a privilege CI runners lack.
const posixOnly = describe.skipIf(process.platform === 'win32');

/** A served root and a sibling outside it, both realpath'd (macOS /var). */
function rootAndOutside(): { root: string; outside: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'canary-symlink-')));
  dirs.push(base);
  const root = join(base, 'root');
  const outside = join(base, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  return { root, outside };
}

posixOnly('write_test_file refuses to write through a symlink', () => {
  it('refuses a dangling symlink at the target and writes nothing outside', () => {
    const { root, outside } = rootAndOutside();
    const link = join(root, 'x.test.ts');
    symlinkSync(join(outside, 'escaped.test.ts'), link);
    const result = writeTestFileImpl('x.test.ts', 'PWNED', 'vitest', root);
    expect(result['written_path']).toBeUndefined();
    expect(String(result['error'])).toContain('symlink');
    expect(String(result['error'])).toContain(link);
    expect(readdirSync(outside)).toEqual([]);
  });

  it('refuses a symlink to an existing file outside and leaves it intact', () => {
    const { root, outside } = rootAndOutside();
    const victim = join(outside, 'victim.test.ts');
    writeFileSync(victim, 'ORIGINAL', 'utf-8');
    symlinkSync(victim, join(root, 'x.test.ts'));
    const result = writeTestFileImpl('x.test.ts', 'PWNED', 'vitest', root);
    expect(result['written_path']).toBeUndefined();
    expect(String(result['error'])).toBeTruthy();
    expect(readFileSync(victim, 'utf-8')).toBe('ORIGINAL');
  });

  it('refuses a symlink at the target even when it points inside the root', () => {
    // An overwrite through a link writes a file other than the one reported
    // in `written_path`; the final component is lstat'd, never followed.
    const { root } = rootAndOutside();
    writeFileSync(join(root, 'real.test.ts'), 'ORIGINAL', 'utf-8');
    const link = join(root, 'x.test.ts');
    symlinkSync(join(root, 'real.test.ts'), link);
    const result = writeTestFileImpl('x.test.ts', 'PWNED', 'vitest', root);
    expect(String(result['error'])).toContain(link);
    expect(readFileSync(join(root, 'real.test.ts'), 'utf-8')).toBe('ORIGINAL');
  });

  it('refuses a dangling symlinked directory in the not-yet-created tail', () => {
    const { root, outside } = rootAndOutside();
    const link = join(root, 'sub');
    symlinkSync(join(outside, 'made'), link);
    const result = writeTestFileImpl('sub/t.test.ts', 'PWNED', 'vitest', root);
    expect(result['written_path']).toBeUndefined();
    expect(String(result['error'])).toContain(link);
    expect(readdirSync(outside)).toEqual([]);
  });

  it('still overwrites a regular file inside the root', () => {
    const { root } = rootAndOutside();
    writeFileSync(join(root, 'x.test.ts'), 'OLD', 'utf-8');
    const result = writeTestFileImpl('x.test.ts', 'NEW', 'vitest', root);
    expect(result).toEqual({ written_path: join(root, 'x.test.ts') });
    expect(readFileSync(join(root, 'x.test.ts'), 'utf-8')).toBe('NEW');
  });

  it('still accepts a `..`-prefixed descendant name (#1473)', () => {
    const { root } = rootAndOutside();
    const result = writeTestFileImpl('..foo.test.ts', 'ok', 'vitest', root);
    expect(result).toEqual({ written_path: join(root, '..foo.test.ts') });
  });
});

posixOnly('init_suite / Scaffolder refuse to write through a symlink', () => {
  it('refuses a dangling symlink at a template file and writes nothing outside', () => {
    const { root, outside } = rootAndOutside();
    const link = join(root, 'vitest.config.ts');
    symlinkSync(join(outside, 'escaped.ts'), link);
    expect(() => new Scaffolder().scaffold('vitest', root)).toThrow(link);
    expect(readdirSync(outside)).toEqual([]);
  });

  it('init_suite refuses (the tool wrapper turns the throw into an error)', () => {
    const { root, outside } = rootAndOutside();
    const link = join(root, 'vitest.config.ts');
    symlinkSync(join(outside, 'escaped.ts'), link);
    expect(() => initSuiteImpl('vitest', '', root)).toThrow(link);
    expect(readdirSync(outside)).toEqual([]);
  });

  it('refuses before creating anything when any template path is a link', () => {
    // Pre-flight: a refusal must not leave a half-scaffolded suite behind.
    const { root, outside } = rootAndOutside();
    symlinkSync(join(outside, 'escaped.ts'), join(root, 'vitest.config.ts'));
    expect(() => new Scaffolder().scaffold('vitest', root)).toThrow();
    expect(existsSync(join(root, 'tests'))).toBe(false);
  });

  it('refuses a symlinked template directory pointing outside', () => {
    const { root, outside } = rootAndOutside();
    const link = join(root, 'tests');
    symlinkSync(outside, link);
    expect(() => new Scaffolder().scaffold('vitest', root)).toThrow(link);
    expect(readdirSync(outside)).toEqual([]);
  });

  it('still scaffolds into a clean root and skips an existing regular file', () => {
    const { root } = rootAndOutside();
    writeFileSync(join(root, 'vitest.config.ts'), 'MINE', 'utf-8');
    const result = new Scaffolder().scaffold('vitest', root);
    expect(result['status']).toBe('scaffolded');
    expect(result['skipped_files']).toContain('vitest.config.ts');
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf-8')).toBe('MINE');
  });
});

const PROBE_YML = 'name: probe\non: pull_request\njobs: {}\n';

/** A target root, an outside dir, and an overlay with one workflow skill. */
function probeSetup(): {
  root: string;
  outside: string;
  overlay: string;
  skillDir: string;
  mig: HarnessMigrator;
} {
  const { root, outside } = rootAndOutside();
  const overlay = join(root, '..', 'overlay');
  const home = join(root, '..', 'home');
  const skillDir = join(overlay, '.canary', 'skills', 'canary-symlink-probe');
  mkdirSync(join(skillDir, 'templates'), { recursive: true });
  mkdirSync(home);
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    '---\nname: canary-symlink-probe\ndeploy_to: [all]\n' +
      'install_workflows: [templates/probe.yml]\n---\n\n# probe\n',
    'utf-8',
  );
  writeFileSync(join(skillDir, 'templates', 'probe.yml'), PROBE_YML, 'utf-8');
  return { root, outside, overlay, skillDir, mig: new HarnessMigrator(home) };
}

posixOnly(
  'migrate --apply workflow install refuses to write through a symlink',
  () => {
    const setup = probeSetup;

    it('refuses a dangling symlink at the workflow destination', () => {
      const { root, outside, overlay, mig } = setup();
      mkdirSync(join(root, '.github', 'workflows'), { recursive: true });
      const link = join(root, '.github', 'workflows', 'probe.yml');
      symlinkSync(join(outside, 'escaped.yml'), link);
      expect(() => mig.installWorkflows(['api'], overlay, root, false)).toThrow(
        link,
      );
      expect(readdirSync(outside)).toEqual([]);
    });

    it('refuses a symlinked .github directory pointing outside', () => {
      const { root, outside, overlay, mig } = setup();
      const link = join(root, '.github');
      symlinkSync(outside, link);
      expect(() => mig.installWorkflows(['api'], overlay, root, false)).toThrow(
        link,
      );
      expect(readdirSync(outside)).toEqual([]);
    });

    it('still installs into a clean target', () => {
      const { root, overlay, mig } = setup();
      const results = mig.installWorkflows(['api'], overlay, root, false);
      expect(results.map((r) => r.status)).toEqual(['installed']);
      expect(existsSync(join(root, '.github', 'workflows', 'probe.yml'))).toBe(
        true,
      );
    });
  },
);

posixOnly(
  'migrate --apply skill deploy refuses to write through a symlink',
  () => {
    const deploy = (s: ReturnType<typeof probeSetup>) => () =>
      s.mig.deploySkills(['api'], s.overlay, s.root, false);

    it('refuses a `.canary` link pointing outside and deletes nothing there', () => {
      const s = probeSetup();
      writeFileSync(join(s.outside, 'keep.txt'), 'KEEP', 'utf-8');
      const link = join(s.root, '.canary');
      symlinkSync(s.outside, link);
      expect(deploy(s)).toThrow(link);
      expect(readdirSync(s.outside)).toEqual(['keep.txt']);
    });

    it('refuses a `.canary/skills` link pointing outside', () => {
      const s = probeSetup();
      mkdirSync(join(s.root, '.canary'));
      const link = join(s.root, '.canary', 'skills');
      symlinkSync(s.outside, link);
      expect(deploy(s)).toThrow(link);
      expect(readdirSync(s.outside)).toEqual([]);
    });

    it('never writes through a planted link where the skill directory goes', () => {
      // An existing dest reads as "locally edited" (no manifest row), so deploy
      // skips it; the write guard in placeSkillDir is the backstop either way.
      const s = probeSetup();
      mkdirSync(join(s.root, '.canary', 'skills'), { recursive: true });
      const link = join(s.root, '.canary', 'skills', 'canary-symlink-probe');
      symlinkSync(s.outside, link);
      const results = s.mig.deploySkills(['api'], s.overlay, s.root, false);
      expect(results.map((r) => r.status)).toEqual(['skipped']);
      expect(readdirSync(s.outside)).toEqual([]);
    });

    it('refuses a skill whose tree holds a link leading outside it', () => {
      // cpSync recreates a link as an ABSOLUTE link to its source target, so the
      // deployed tree would reach outside content on the machine that ran it.
      const s = probeSetup();
      writeFileSync(join(s.outside, 'secret'), 'SECRET', 'utf-8');
      const link = join(s.skillDir, 'leak');
      symlinkSync(join('..', '..', '..', '..', 'outside', 'secret'), link);
      expect(deploy(s)).toThrow(link);
      expect(existsSync(join(s.root, '.canary', 'skills'))).toBe(false);
    });

    it('refuses a skill holding an absolute link', () => {
      const s = probeSetup();
      const link = join(s.skillDir, 'abs');
      symlinkSync(join(s.skillDir, 'SKILL.md'), link);
      expect(deploy(s)).toThrow(link);
    });

    it('keeps an intra-skill relative link relative and inside the copy', () => {
      const s = probeSetup();
      symlinkSync('SKILL.md', join(s.skillDir, 'README.md'));
      const results = s.mig.deploySkills(['api'], s.overlay, s.root, false);
      expect(results.map((r) => r.status)).toEqual(['copied']);
      const dest = join(s.root, '.canary', 'skills', 'canary-symlink-probe');
      expect(readlinkSync(join(dest, 'README.md'))).toBe('SKILL.md');
    });

    it('refuses a dangling manifest link written by the workflow install', () => {
      const s = probeSetup();
      mkdirSync(join(s.root, '.canary', 'skills'), { recursive: true });
      const link = join(s.root, '.canary', 'skills', DEPLOY_MANIFEST_NAME);
      symlinkSync(join(s.outside, 'manifest.json'), link);
      expect(() =>
        s.mig.installWorkflows(['api'], s.overlay, s.root, false),
      ).toThrow(link);
      expect(readdirSync(s.outside)).toEqual([]);
    });

    it('refuses a `.canary` link before the workflow install writes its manifest', () => {
      const s = probeSetup();
      const link = join(s.root, '.canary');
      symlinkSync(s.outside, link);
      expect(() =>
        s.mig.installWorkflows(['api'], s.overlay, s.root, false),
      ).toThrow(link);
      expect(readdirSync(s.outside)).toEqual([]);
    });

    it('refuses a `.canary` link when only the manifest record is due', () => {
      const s = probeSetup();
      mkdirSync(join(s.root, '.github', 'workflows'), { recursive: true });
      const current = join(s.root, '.github', 'workflows', 'probe.yml');
      writeFileSync(current, PROBE_YML, 'utf-8');
      const link = join(s.root, '.canary');
      symlinkSync(s.outside, link);
      expect(() =>
        s.mig.installWorkflows(['api'], s.overlay, s.root, false),
      ).toThrow(link);
      expect(readdirSync(s.outside)).toEqual([]);
    });

    it('still deploys into a clean target and writes the manifest', () => {
      const s = probeSetup();
      const results = s.mig.deploySkills(['api'], s.overlay, s.root, false);
      expect(results.map((r) => r.status)).toEqual(['copied']);
      expect(
        existsSync(join(s.root, '.canary', 'skills', DEPLOY_MANIFEST_NAME)),
      ).toBe(true);
    });
  },
);

posixOnly('migrate --apply refuses an untrusted skill-dir base', () => {
  const deploy = (s: ReturnType<typeof probeSetup>) => () =>
    s.mig.deploySkills(['api'], s.overlay, s.root, false);

  it('refuses a dangling link that only looks contained (`up` + `leak`)', () => {
    // `a/up -> ..` resolves to the skill dir itself (contained). `leak ->
    // a/up/../../x` normalises lexically to `<skill>/x`, but the OS follows
    // `up` before applying `..` and lands two levels above the skill. It
    // dangles, so a realpath check alone cannot see where it goes.
    const s = probeSetup();
    mkdirSync(join(s.skillDir, 'a'));
    symlinkSync('..', join(s.skillDir, 'a', 'up'));
    const link = join(s.skillDir, 'leak');
    symlinkSync(join('a', 'up', '..', '..', 'not-there'), link);
    expect(deploy(s)).toThrow(link);
    expect(existsSync(join(s.root, '.canary', 'skills'))).toBe(false);
  });

  it('refuses an overlay skill directory that is a link outside the overlay', () => {
    const s = probeSetup();
    const elsewhere = join(s.outside, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(
      join(elsewhere, 'SKILL.md'),
      '---\nname: canary-elsewhere\ndeploy_to: [all]\n---\n\n# e\n',
      'utf-8',
    );
    writeFileSync(join(elsewhere, 'secret'), 'SECRET', 'utf-8');
    const link = join(s.overlay, '.canary', 'skills', 'canary-elsewhere');
    symlinkSync(elsewhere, link);
    expect(deploy(s)).toThrow(link);
    expect(
      existsSync(join(s.root, '.canary', 'skills', 'canary-elsewhere')),
    ).toBe(false);
    expect(() =>
      s.mig.installWorkflows(['api'], s.overlay, s.root, false),
    ).toThrow(link);
  });

  it('refuses an overlay skill directory linked to `../..`', () => {
    const s = probeSetup();
    writeFileSync(
      join(s.overlay, 'SKILL.md'),
      '---\nname: canary-loop\ndeploy_to: [all]\n---\n\n# loop\n',
      'utf-8',
    );
    const link = join(s.overlay, '.canary', 'skills', 'canary-loop');
    symlinkSync(join('..', '..'), link);
    expect(deploy(s)).toThrow(link);
    expect(existsSync(join(s.root, '.canary', 'skills', 'canary-loop'))).toBe(
      false,
    );
  });

  it('refuses a symlinked skill directory in the ~/.canary/skills tier too', () => {
    const s = probeSetup();
    const homeSkills = join(s.root, '..', 'home', '.canary', 'skills');
    mkdirSync(homeSkills, { recursive: true });
    const elsewhere = join(s.outside, 'mine');
    mkdirSync(elsewhere);
    writeFileSync(
      join(elsewhere, 'SKILL.md'),
      '---\nname: canary-mine\ndeploy_to: [all]\n---\n\n# m\n',
      'utf-8',
    );
    const link = join(homeSkills, 'canary-mine');
    symlinkSync(elsewhere, link);
    expect(deploy(s)).toThrow(link);
  });

  it('never writes through a target `.canary/skills/<name>` linked to `../..`', () => {
    const s = probeSetup();
    mkdirSync(join(s.root, '.canary', 'skills'), { recursive: true });
    writeFileSync(join(s.root, 'keep.txt'), 'KEEP', 'utf-8');
    const slot = join(s.root, '.canary', 'skills', 'canary-symlink-probe');
    symlinkSync(join('..', '..'), slot);
    const results = s.mig.deploySkills(['api'], s.overlay, s.root, false);
    expect(results.map((r) => r.status)).toEqual(['skipped']);
    expect(readdirSync(s.root).sort()).toEqual(['.canary', 'keep.txt']);
    expect(readFileSync(join(s.root, 'keep.txt'), 'utf-8')).toBe('KEEP');
  });
});

posixOnly('migrate --apply refuses a linked overlay `.canary` ancestor', () => {
  /** Move the probe overlay's `.canary` (or `.canary/skills`) outside and link it back. */
  function relocate(s: ReturnType<typeof probeSetup>, rel: string[]): string {
    const real = join(s.overlay, ...rel);
    const moved = join(s.outside, rel.join('-'));
    renameSync(real, moved);
    symlinkSync(moved, real);
    return real;
  }

  it('refuses an overlay `.canary` that links outside the overlay', () => {
    const s = probeSetup();
    const link = relocate(s, ['.canary']);
    expect(() => s.mig.deploySkills(['api'], s.overlay, s.root, false)).toThrow(
      link,
    );
    expect(() =>
      s.mig.installWorkflows(['api'], s.overlay, s.root, false),
    ).toThrow(link);
    expect(existsSync(join(s.root, '.canary'))).toBe(false);
    expect(existsSync(join(s.root, '.github'))).toBe(false);
  });

  it('refuses a linked `.canary` when the skills dir is passed directly', () => {
    const s = probeSetup();
    const link = relocate(s, ['.canary']);
    const direct = join(s.overlay, '.canary', 'skills');
    expect(() => s.mig.deploySkills(['api'], direct, s.root, false)).toThrow(
      link,
    );
    expect(() =>
      s.mig.installWorkflows(['api'], direct, s.root, false),
    ).toThrow(link);
    expect(existsSync(join(s.root, '.canary'))).toBe(false);
  });

  it('refuses a linked `.canary/skills` when it is passed directly', () => {
    const s = probeSetup();
    const link = relocate(s, ['.canary', 'skills']);
    expect(() => s.mig.deploySkills(['api'], link, s.root, false)).toThrow(
      link,
    );
    expect(existsSync(join(s.root, '.canary'))).toBe(false);
  });

  it('still deploys when a real skills dir is passed directly (control)', () => {
    const s = probeSetup();
    const direct = join(s.overlay, '.canary', 'skills');
    const results = s.mig.deploySkills(['api'], direct, s.root, false);
    expect(results.map((r) => r.status)).toEqual(['copied']);
  });

  it('refuses an overlay `.canary/skills` that links outside the overlay', () => {
    const s = probeSetup();
    const link = relocate(s, ['.canary', 'skills']);
    expect(() => s.mig.deploySkills(['api'], s.overlay, s.root, false)).toThrow(
      link,
    );
    expect(existsSync(join(s.root, '.canary'))).toBe(false);
  });
});

posixOnly('every overlay entry shape gets the same ancestor check', () => {
  type Shape = {
    shape: string;
    /** Arrange the overlay; return the overlayPath argument and, if refused, the link. */
    arrange: (s: ReturnType<typeof probeSetup>) => {
      arg: string;
      link?: string;
    };
  };
  /** Move `<overlay>/<rel>` outside the overlay and link it back. */
  const relocate = (s: ReturnType<typeof probeSetup>, rel: string[]) => {
    const real = join(s.overlay, ...rel);
    const moved = join(s.outside, rel.join('-'));
    renameSync(real, moved);
    symlinkSync(moved, real);
    return real;
  };
  const skills = (s: ReturnType<typeof probeSetup>) =>
    join(s.overlay, '.canary', 'skills');
  const shapes: Shape[] = [
    { shape: 'overlay root', arrange: (s) => ({ arg: s.overlay }) },
    { shape: 'direct skills dir', arrange: (s) => ({ arg: skills(s) }) },
    {
      shape: 'overlay root, linked .canary',
      arrange: (s) => ({ arg: s.overlay, link: relocate(s, ['.canary']) }),
    },
    {
      shape: 'overlay root, linked skills',
      arrange: (s) => ({
        arg: s.overlay,
        link: relocate(s, ['.canary', 'skills']),
      }),
    },
    {
      shape: 'direct skills dir, linked .canary',
      arrange: (s) => ({ arg: skills(s), link: relocate(s, ['.canary']) }),
    },
    {
      shape: 'direct skills dir, linked skills',
      arrange: (s) => ({
        arg: skills(s),
        link: relocate(s, ['.canary', 'skills']),
      }),
    },
    {
      // The link target itself holds `.canary/skills/<skill>/SKILL.md`, so a
      // nested-first lookup would find a skills dir INSIDE the link target
      // and never look at the link.
      shape: 'direct skills dir, link-in-target',
      arrange: (s) => {
        const target = join(s.outside, 'decoy');
        const inner = join(target, '.canary', 'skills', 'canary-decoy');
        mkdirSync(inner, { recursive: true });
        writeFileSync(
          join(inner, 'SKILL.md'),
          '---\nname: canary-decoy\ndeploy_to: [all]\n' +
            'install_workflows: [templates/decoy.yml]\n---\n\n# d\n',
          'utf-8',
        );
        mkdirSync(join(inner, 'templates'));
        writeFileSync(join(inner, 'templates', 'decoy.yml'), PROBE_YML);
        rmSync(join(s.overlay, '.canary'), { recursive: true });
        mkdirSync(join(s.overlay, '.canary'));
        const link = join(s.overlay, '.canary', 'skills');
        symlinkSync(target, link);
        return { arg: link, link };
      },
    },
  ];

  it.each(shapes)('$shape', ({ arrange }) => {
    const s = probeSetup();
    const { arg, link } = arrange(s);
    if (link === undefined) {
      const results = s.mig.deploySkills(['api'], arg, s.root, false);
      expect(results.map((r) => r.status)).toEqual(['copied']);
      return;
    }
    expect(() => s.mig.deploySkills(['api'], arg, s.root, false)).toThrow(link);
    expect(() => s.mig.installWorkflows(['api'], arg, s.root, false)).toThrow(
      link,
    );
    expect(existsSync(join(s.root, '.canary'))).toBe(false);
    expect(existsSync(join(s.root, '.github'))).toBe(false);
  });
});
