import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { loadManifest } from '../src/coverage-map/inputs/manifest.js';

const S = 'canary.coverage-config/1';
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'cm-paths-'));
  dirs.push(d);
  return d;
}

// Relative paths resolve against the root; absolute ones are used as-is,
// the same way --runs honours an absolute path.
describe('manifest path resolution', () => {
  it('reads an absolute --config outside the root as-is', () => {
    const elsewhere = join(tmp(), 'cov.json');
    writeFileSync(elsewhere, JSON.stringify({ schema: S, noUi: [] }));
    const r = loadManifest(tmp(), elsewhere);
    expect(r.errors).toEqual([]);
    expect(r.manifest?.path).toBe(elsewhere);
  });

  it('reads an absolute journeys.from outside the root as-is', () => {
    const list = join(tmp(), 'journeys.json');
    writeFileSync(list, JSON.stringify([{ id: 'login' }]));
    const root = tmp();
    writeFileSync(
      join(root, 'cov.json'),
      JSON.stringify({ schema: S, journeys: { from: list } }),
    );
    const r = loadManifest(root, 'cov.json');
    expect(r.errors).toEqual([]);
    expect(r.manifest?.journeys.map((j) => j.id)).toEqual(['login']);
  });

  it('still resolves a relative --config against the root', () => {
    const root = tmp();
    writeFileSync(join(root, 'cov.json'), JSON.stringify({ schema: S }));
    expect(loadManifest(root, 'cov.json').errors).toEqual([]);
  });
});
