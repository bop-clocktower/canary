/**
 * The bundled flat slash-command skills are retired (#1217).
 *
 * `agents/skills/canary:{generate,init,migrate}.md` were never loaded by the
 * Claude Code plugin (its manifest and the `commands/` scan skip them), yet
 * `SkillRegistry` read every flat `agents/skills/*.md` as a bundled skill.
 * So `canary skills list` advertised three names no plugin surface backed,
 * and `canary skills run` resolved them. These cases run against the REAL
 * bundled tree, so reviving the flat tier together with the three files fails
 * here; the injected fixture in skill-registry.test.ts pins the tier alone.
 */

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { SkillRegistry } from '../src/core/skill-registry.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const AGENTS_SKILLS = join(REPO_ROOT, 'agents', 'skills');
const RETIRED = ['canary:generate', 'canary:init', 'canary:migrate'];

const tmps: string[] = [];
afterEach(() => {
  while (tmps.length) rmTmp(tmps.pop()!);
});

/** A git root with nothing in it, so the local tier finds no skill. */
function isolatedRoot(): string {
  const root = mkTmp();
  tmps.push(root);
  mkdirSync(join(root, '.git'));
  return root;
}

/** A home with no `.canary`, so the overlay and global tiers are empty. */
function emptyHome(): string {
  const home = mkTmp();
  tmps.push(home);
  return home;
}

function realRegistry(home: string): SkillRegistry {
  return new SkillRegistry(home, AGENTS_SKILLS);
}

describe('retired bundled slash skills (#1217)', () => {
  it('discovery over the real bundled tree surfaces none of them', () => {
    const names = realRegistry(emptyHome())
      .discover(isolatedRoot())
      .map((s) => s.name);
    // Denominator: the bundled tier did run and found skills.
    expect(names.length).toBeGreaterThan(0);
    for (const name of RETIRED) expect(names).not.toContain(name);
  });

  it('nested harness skills are still discovered as bundled', () => {
    const skills = realRegistry(emptyHome()).discover(isolatedRoot());
    const cassandra = skills.find((s) => s.name === 'canary-cassandra');
    expect(cassandra?.source).toBe('bundled');
  });

  it('`canary skills list` prints no /canary: slash name', async () => {
    const home = emptyHome();
    const res = await invokeCanary(['skills', 'list'], {
      cwd: isolatedRoot(),
      deps: { makeSkillRegistry: () => realRegistry(home) },
    });
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('/canary-cassandra');
    expect(res.stdout).not.toContain('/canary:');
  });

  it('`canary skills run canary:init` fails as an unknown skill', async () => {
    const home = emptyHome();
    const res = await invokeCanary(['skills', 'run', 'canary:init'], {
      cwd: isolatedRoot(),
      deps: { makeSkillRegistry: () => realRegistry(home) },
    });
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('No skill named');
    expect(res.stdout).toContain('canary:init');
  });
});
