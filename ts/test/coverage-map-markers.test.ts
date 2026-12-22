import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadMarkers } from '../src/coverage-map/markers.js';
import { DEPLOYABLE_KINDS } from '../src/coverage-map/types.js';

function refused(body: unknown): () => unknown {
  const path = join(mkdtempSync(join(tmpdir(), 'cm-markers-')), 'markers.json');
  writeFileSync(path, JSON.stringify(body));
  return () => {
    try {
      return loadMarkers(path);
    } finally {
      rmSync(dirname(path), { recursive: true, force: true });
    }
  };
}

describe('marker table (markers.json is data)', () => {
  const table = loadMarkers();

  it('lists every kind once, in precedence order, package last', () => {
    expect(table.kinds.map((k) => k.kind)).toEqual([...DEPLOYABLE_KINDS]);
  });

  it('gives every kind a rule, and every pattern compiles', () => {
    for (const k of table.kinds) {
      expect(k.rules.length, k.kind).toBeGreaterThan(0);
      for (const r of k.rules)
        for (const p of r.contains ?? [])
          expect(() => new RegExp(p, 'm')).not.toThrow();
    }
  });

  it('marks cli by a parsed top-level key, not a regex (N8)', () => {
    const cli = table.kinds.find((k) => k.kind === 'cli');
    expect(cli?.rules).toEqual([{ file: 'package.json', jsonKeys: ['bin'] }]);
  });

  it('lists candidate markers for unclassified rows', () => {
    expect(table.candidates).toContain('webpack.config*');
  });

  it('refuses a table with the wrong schema', () => {
    expect(refused({ schema: 'x', kinds: [] })).toThrow(/schema/);
  });

  it('refuses an unknown kind', () => {
    expect(
      refused({
        schema: 'canary.coverage-markers/1',
        kinds: [{ kind: 'blimp', rules: [] }],
      }),
    ).toThrow(/unknown kind blimp/);
  });

  it('refuses ** in a rule file, whose depth picks the owner (S12)', () => {
    expect(
      refused({
        schema: 'canary.coverage-markers/1',
        kinds: [{ kind: 'web', rules: [{ file: 'config/**/next.config.*' }] }],
        candidates: [],
      }),
    ).toThrow(/config\/\*\*\/next\.config\.\*.*\*\*/);
  });
});
