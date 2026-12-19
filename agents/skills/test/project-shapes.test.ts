// The made-up projects every panel is tested against (#1151, ADR 0053).
import { describe, expect, it } from 'vitest';
import { SHAPE_NAMES, projectShape } from '../lib/contracts/shapes/index.mjs';
import { validateDocument } from '../lib/contracts/validate.mjs';
import { NOW } from './site-feed-builders.js';

const shape = (name: string) => projectShape(name, { now: NOW });

describe('project shapes', () => {
  it('are the seven the spec names', () => {
    expect(SHAPE_NAMES).toEqual([
      'full',
      'unit-only',
      'browser-only',
      'junit',
      'tag-driven',
      'sparse',
      'empty',
    ]);
  });

  it.each(SHAPE_NAMES)('%s: every run and the feed validate', (name) => {
    const { runs, site } = shape(name);
    for (const r of runs)
      expect(validateDocument(r, { layer: 'run' }).errors).toEqual([]);
    expect(validateDocument(site, { layer: 'site' }).errors).toEqual([]);
    expect(site.runs).toHaveLength(runs.length);
  });

  it.each(SHAPE_NAMES)('%s: the same clock gives the same bytes', (name) => {
    expect(JSON.stringify(shape(name))).toBe(JSON.stringify(shape(name)));
  });

  it('have the trait that makes each one different', () => {
    const results = (name: string) =>
      shape(name).runs.flatMap((r: any) => r.results);
    expect(results('unit-only').length).toBeGreaterThan(2000);
    expect(shape('browser-only').runs.every((r: any) => r.run.shard)).toBe(
      true,
    );
    expect(results('junit').some((t: any) => 'description' in t)).toBe(false);
    expect(shape('tag-driven').site.features).toBeNull();
    expect(shape('tag-driven').site.tag_groups).toHaveLength(1);
    expect(shape('sparse').runs).toHaveLength(1);
    expect(shape('empty').runs).toEqual([]);
    expect(shape('empty').site.suites).toHaveLength(2);
  });

  it('refuses a name it does not have, listing those it does', () => {
    expect(() => projectShape('toString')).toThrow(/full, unit-only/);
  });
});
