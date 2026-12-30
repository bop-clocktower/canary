/**
 * #2084: only a MISSING `.deploy-manifest.json` counts as empty. One that is
 * there but cannot be used records which files canary wrote, so reading it as
 * empty turned every stale skill into a "local edit", and `--apply` then
 * replaced the records with a file that had lost them.
 */

import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DeployManifestError,
  manifestText,
  migrateErrorExit,
  readManifestDoc,
} from '../src/core/deploy-manifest.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

/** Every file below `root` with its bytes. */
function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of readdirSync(root, { recursive: true }) as string[]) {
    const path = join(root, rel);
    out[rel] = statSync(path).isDirectory()
      ? '<dir>'
      : readFileSync(path, 'latin1');
  }
  return out;
}

describe('a deploy manifest that is there but cannot be used (#2084)', () => {
  let base: string;
  let project: string;
  let manifest: string;
  let overlay: string;

  const run = (...args: string[]) =>
    invokeCanary(['migrate', '--path', project, ...args], {
      deps: { home: () => join(base, 'home') },
    });

  const skill = (name: string, version: string): void => {
    const dir = join(overlay, '.canary', 'skills', name);
    mkdirSync(join(dir, 'templates'), { recursive: true });
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndeploy_to: [all]\ninstall_workflows: [templates/${name}.yml]\n` +
        `workflow_template_version: 1\n---\n\n${version}\n`,
    );
    writeFileSync(join(dir, 'templates', `${name}.yml`), `name: ${version}\n`);
  };

  beforeEach(async () => {
    base = mkTmp();
    project = join(base, 'proj');
    overlay = join(base, 'overlay');
    manifest = join(project, '.canary', 'skills', '.deploy-manifest.json');
    mkdirSync(join(project, '.harness'), { recursive: true });
    mkdirSync(join(base, 'home'));
    writeFileSync(
      join(project, 'harness.config.json'),
      '{"framework": "vitest"}',
    );
    skill('one', 'v1');
    skill('two', 'v1');
    const first = await run('--from', overlay, '--apply');
    expect(first.code, first.stderr).toBe(0);
    // Both skills are now behind, and a third is new: work an apply would do.
    skill('one', 'v2');
    skill('two', 'v2');
    skill('three', 'v1');
    rmSync(join(project, 'vitest.config.ts'), { force: true });
  });

  afterEach(() => rmTmp(base));

  const truncated = (): string => readFileSync(manifest, 'utf-8').slice(0, -20);

  const unusable: [string, () => string, RegExp][] = [
    ['a truncated file', truncated, /not valid JSON/],
    ['an empty file', () => '', /not valid JSON/],
    ['a list', () => '[]', /not a JSON object/],
    ['null', () => 'null', /not a JSON object/],
    [
      'skills that are not an object',
      () => '{"schemaVersion":1,"skills":[]}',
      /"skills" is not an object/,
    ],
    [
      'skills that are a number',
      () => '{"schemaVersion":1,"skills":5}',
      /"skills" is not an object/,
    ],
    [
      'workflows that are not an object',
      () => '{"schemaVersion":1,"skills":{},"workflows":null}',
      /"workflows" is not an object/,
    ],
    ...['null', '"x"', '[]', '{}', '{"hash":null}', '{"hash":""}'].map(
      (entry): [string, () => string, RegExp] => [
        `a skill entry of ${entry}`,
        () => `{"schemaVersion":1,"skills":{"one":${entry}}}`,
        /the "skills" entry "one" has no hash/,
      ],
    ),
    [
      'a workflow entry with no hash',
      () =>
        '{"schemaVersion":1,"skills":{},"workflows":{"one.yml":{"version":"1"}}}',
      /the "workflows" entry "one.yml" has no hash/,
    ],
  ];

  for (const [label, content, reason] of unusable) {
    for (const mode of [['--check'], ['--apply'], ['--apply', '--force'], []]) {
      it(`refuses ${label} with exit 2 and writes nothing: migrate ${mode.join(' ')}`, async () => {
        writeFileSync(manifest, content());
        const before = snapshot(project);

        const res = await run('--from', overlay, ...mode);

        expect(res.code).toBe(2);
        expect(res.stderr).toMatch(reason);
        expect(res.stderr).toContain('.deploy-manifest.json');
        expect(res.stderr).toContain('Nothing was written');
        expect(res.stdout).not.toMatch(/Local edits|local_edit/);
        expect(snapshot(project)).toEqual(before);
      });
    }
  }

  it('refuses it for the adoption report too, and when no overlay is given', async () => {
    writeFileSync(manifest, truncated());
    const before = snapshot(project);

    const report = await run('--from', overlay, '--adoption-report');
    const scaffold = await run('--apply');

    expect([report.code, scaffold.code]).toEqual([2, 2]);
    expect(snapshot(project)).toEqual(before);
  });

  it('refuses a manifest it may not read, naming the reason', async () => {
    rmSync(manifest);
    mkdirSync(manifest);
    const res = await run('--from', overlay, '--check');
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('could not be read: EISDIR');
  });

  it.skipIf(process.getuid?.() === 0)(
    'refuses one without permission',
    async () => {
      chmodSync(manifest, 0o000);
      const res = await run('--from', overlay, '--apply');
      chmodSync(manifest, 0o644);
      expect(res.code).toBe(2);
      expect(res.stderr).toContain('could not be read: EACCES');
    },
  );

  for (const mode of [['--check'], ['--apply'], []]) {
    it(`refuses a manifest link to nothing before any copy: migrate ${mode.join(' ')}`, async () => {
      rmSync(manifest);
      const before = snapshot(project);
      symlinkSync(join(base, 'gone.json'), manifest);

      const res = await run('--from', overlay, ...mode);

      expect(res.code).toBe(2);
      expect(res.stderr).toContain('is a link to a file that does not exist');
      rmSync(manifest);
      expect(snapshot(project)).toEqual(before);
      expect(readdirSync(base)).not.toContain('gone.json');
    });
  }

  it('copies nothing when the manifest is a live link, which it will not write through', async () => {
    const target = join(base, 'elsewhere.json');
    writeFileSync(target, readFileSync(manifest));
    rmSync(manifest);
    symlinkSync(target, manifest);
    const before = snapshot(project);

    const applied = await run('--from', overlay, '--apply');

    expect(applied.code).toBe(1);
    expect(applied.stderr).toContain('refusing to write through a symlink');
    expect(snapshot(project)).toEqual(before);
    // Reading through it is harmless, so the gate still answers.
    expect((await run('--from', overlay, '--check')).code).toBe(1);
  });

  it('installs no workflow when the manifest is a live link', async () => {
    // Skills current, workflow gone: only the workflow phase has work.
    expect((await run('--from', overlay, '--apply', '--force')).code).toBe(0);
    const target = join(base, 'elsewhere.json');
    writeFileSync(target, readFileSync(manifest));
    rmSync(manifest);
    symlinkSync(target, manifest);
    rmSync(join(project, '.github', 'workflows', 'one.yml'));
    const before = snapshot(project);

    const res = await run('--from', overlay, '--apply');

    expect(res.code).toBe(1);
    expect(snapshot(project)).toEqual(before);
  });

  it('keeps stdout empty under --json', async () => {
    writeFileSync(manifest, truncated());
    const res = await run('--from', overlay, '--check', '--json');
    expect(res.code).toBe(2);
    expect(res.stdout.trim()).toBe('');
  });

  it('does not quote the file in the message', async () => {
    writeFileSync(manifest, 'planted-text {');
    const res = await run('--from', overlay, '--check');
    expect(res.stderr).not.toContain('planted-text');
  });

  it('still reads a missing manifest as empty: deployed skills are local edits', async () => {
    rmSync(manifest);
    const res = await run('--from', overlay, '--check');
    expect(res.code).toBe(2);
    expect(res.stdout).toContain('Local edits');
    expect(res.stderr).toBe('');
  });

  it('reads as empty when the skills folder is a file: no manifest is there', () => {
    const file = join(base, 'plain-file');
    writeFileSync(file, 'x');
    expect(readManifestDoc(join(file, '.deploy-manifest.json'))).toEqual({
      skills: {},
      workflows: {},
    });
  });

  it('writes ASCII, and no workflows section when there are none', () => {
    const skills = { d: { name: 'd\u00e9mo', hash: 'h' } };
    const text = manifestText({ skills, workflows: {} });
    expect(text).toContain('d\\u00e9mo');
    expect(JSON.parse(text)).toEqual({ schemaVersion: 1, skills });
  });

  it('keeps exit 1 for every other migrate failure', () => {
    expect(migrateErrorExit(new Error('no harness project'))).toBe(1);
    expect(migrateErrorExit(new DeployManifestError('p', 'is bad'))).toBe(2);
  });

  it('prints a path with control characters on one plain line', () => {
    const { message } = new DeployManifestError('a\n\u001b[31mb', 'is bad');
    expect(message).not.toMatch(/[\n\u001b]/);
  });

  it('still reads a manifest without a workflows section (canary writes one)', async () => {
    const doc = JSON.parse(readFileSync(manifest, 'utf-8')) as {
      workflows?: unknown;
    };
    expect(Object.keys(doc.workflows as object)).toContain('one.yml');
    delete doc.workflows;
    writeFileSync(manifest, JSON.stringify(doc));

    const res = await run('--from', overlay, '--check');
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('Stale');
  });

  it('still refreshes stale skills from a good manifest', async () => {
    const res = await run('--from', overlay, '--apply');
    expect(res.code).toBe(0);
    const doc = JSON.parse(readFileSync(manifest, 'utf-8')) as {
      skills: object;
    };
    expect(Object.keys(doc.skills).sort()).toEqual(['one', 'three', 'two']);
  });
});
