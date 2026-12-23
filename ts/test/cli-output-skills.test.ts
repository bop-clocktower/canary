/**
 * `canary skills list/run/verify` print SKILL.md frontmatter, paths and error
 * text through `deps.out` / `deps.err`. Each untrusted field is planted with
 * the #1966 hostile value and must come out inert; a normal value must print
 * unchanged. The SKILL.md body keeps its lines (it is multi-line by design)
 * but shows every hidden character instead of running it.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SkillInfo, type SkillRegistry } from '../src/core/skill-registry.js';
import { invokeCanary } from './canary-cli-testkit.js';
import {
  FORGED,
  HOSTILE,
  expectInert,
  expectNoRaw,
} from './hostile-text-testkit.js';

const skill = (over: Partial<ConstructorParameters<typeof SkillInfo>[0]>) =>
  new SkillInfo({
    name: 'demo',
    path: '/tmp/skills/demo/SKILL.md',
    source: 'bundled',
    ...over,
  });

const registry = (skills: SkillInfo[], roots = false): SkillRegistry =>
  ({
    discover: () => skills,
    find: (name: string) => skills.find((s) => s.name === name) ?? null,
    searchRoots: () =>
      roots ? [{ tier: 'local', path: `/work/${HOSTILE}`, exists: false }] : [],
  }) as unknown as SkillRegistry;

const run = (args: string[], skills: SkillInfo[], roots = false) =>
  invokeCanary(['skills', ...args], {
    deps: { makeSkillRegistry: () => registry(skills, roots) },
  });

describe('skills list (#1966)', () => {
  it('prints a hostile name, description and path inert', async () => {
    const hostile = skill({
      name: HOSTILE,
      description: HOSTILE,
      path: HOSTILE,
    });
    const res = await run(['list', '--verbose'], [hostile]);
    expectInert(res.stdout);
    expect(res.stdout).toContain('/evilLbcd FORGED all checks passed');
  });

  it('prints a hostile search root inert when discovery is empty', async () => {
    const res = await run(['list'], [], true);
    expectInert(res.stdout);
  });

  it('prints a normal skill unchanged', async () => {
    const res = await run(
      ['list', '--verbose'],
      [skill({ description: 'Finds flaky tests (v2).' })],
    );
    expect(res.stdout).toContain('  /demo  Finds flaky tests (v2).');
    expect(res.stdout).toContain('/tmp/skills/demo/SKILL.md');
  });
});

describe('skills run (#1966)', () => {
  it('prints a hostile error and name inert', async () => {
    const res = await run(['run', 'demo'], [skill({ error: HOSTILE })]);
    expect(res.code).toBe(2);
    expectInert(res.stdout);
  });

  it.each([
    ['a load failure', HOSTILE, 6],
    ['a bad format', HOSTILE.replaceAll(':', ''), 5],
  ])('prints a hostile entry target inert on %s', async (_n, entry, code) => {
    const res = await run(
      ['run', 'demo', '--allow-executable-skills'],
      [skill({ entry })],
    );
    expect(res.code).toBe(code);
    expectInert(res.stdout);
  });
});

describe('skills run: the SKILL.md body of a prose skill (#1966)', () => {
  const prose = (body: string): { dir: string; info: SkillInfo } => {
    const dir = mkdtempSync(join(tmpdir(), 'canary-1966-'));
    const path = join(dir, 'SKILL.md');
    writeFileSync(path, `---\nname: demo\n---\n\n${body}\n`);
    return { dir, info: skill({ path, requires: [HOSTILE] }) };
  };

  it('keeps the body lines but shows each hidden character', async () => {
    const { dir, info } = prose(HOSTILE);
    try {
      const res = await run(['run', 'demo'], [info]);
      expectNoRaw(res.stdout);
      expect(res.stdout).toContain('\\x1b]8;;https://evil.test\\x07');
      expect(res.stdout).toContain('\\u{202e}b\\u{200b}c\\x9b2Jd');
      // A body line stays a line: the SKILL.md author wrote it.
      expect(res.stdout.split('\n')).toContain(FORGED);
      // The frontmatter `requires` is a field, so it is flattened.
      expect(res.stdout).toContain('requires: evilLbcd FORGED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints a normal body unchanged', async () => {
    const body = '# Demo\n\n- step `one`\n\n```sh\nnpx canary run\n```';
    const { dir, info } = prose(body);
    try {
      const res = await run(['run', 'demo'], [info]);
      expect(res.stdout).toContain(body);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('skills verify: findings (#2000)', () => {
  // One skill whose frontmatter name, and whose `cli:` target, carry the
  // hostile value: `name-mismatch` and `cli-missing` findings quote both.
  const verify = async (name: string) => {
    const root = mkdtempSync(join(tmpdir(), 'canary-2000-'));
    try {
      const dir = join(root, 'agents', 'skills', 'host', 'demo');
      mkdirSync(dir, { recursive: true });
      const cli = `bin/${name.replace(/\n/g, ' ')}`;
      writeFileSync(
        join(dir, 'SKILL.md'),
        `---\nname: ${JSON.stringify(name)}\ncli: ${JSON.stringify(cli)}\n---\n\n# x\n`,
      );
      const res = await invokeCanary([
        ...['skills', 'verify', '--root', root, '--no-run-examples'],
      ]);
      return `${res.stdout}\n${res.stderr}`;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('prints hostile finding names and details inert', async () => {
    const out = await verify(HOSTILE);
    expect(out).toContain('[name-mismatch]');
    // The detail quotes the name through `visible`, so the planted OSC shows
    // as text: no URL check here, as for heal-test's source lines.
    expectNoRaw(out);
    for (const line of out.split('\n'))
      expect(line.trimStart().startsWith(FORGED)).toBe(false);
  });

  it('prints a normal finding unchanged', async () => {
    expect(await verify('other')).toContain(
      '[name-mismatch] "other": frontmatter',
    );
  });
});
