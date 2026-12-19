// The made-up projects every panel is tested against (#1151, ADR 0053).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CI_READY_METRICS } from '../claude-code/canary-starling/scripts/assess.mjs';
import { flakyTests } from '../claude-code/canary-starling/scripts/flaky.mjs';
import { selectRuns } from '../claude-code/canary-starling/scripts/runs.mjs';
import { SHAPE_NAMES, projectShape } from '../lib/contracts/shapes/index.mjs';
import { validateDocument } from '../lib/contracts/validate.mjs';
import { standardItems } from '../lib/site-kit/standard.js';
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

  // What each shape reports is its definition. R/P/N/X: reported, partly
  // reported, not reported, does not apply; columns follow STANDARD_ITEMS.
  const LETTER: Record<string, string> = {
    reported: 'R',
    'partly-reported': 'P',
    'not-reported': 'N',
    'not-applicable': 'X',
  };
  it.each([
    ['full', 'RRRRRRR'],
    ['unit-only', 'RRPNNXR'],
    ['browser-only', 'NRNRPNN'],
    ['junit', 'RRNNNNN'],
    ['tag-driven', 'RRXNNRN'],
    ['sparse', 'NNNNNNN'],
    ['empty', 'RNNNNNN'],
  ])('%s reports exactly %s', (name, states) => {
    expect(
      standardItems(shape(name).site)
        .map((i) => LETTER[i.state])
        .join(''),
    ).toBe(states);
  });

  it('browser-only is more than one browser project', () => {
    const suites = shape('browser-only').runs.map((r: any) => r.run.suite);
    expect(new Set(suites).size).toBeGreaterThan(1);
  });

  it.each(SHAPE_NAMES)(
    '%s: the feed is what starling would compose',
    (name) => {
      const { runs, site } = shape(name);
      const { window, feed } = selectRuns(runs);
      const byId = (list: any[]) =>
        [...list].sort((a, b) => a.run.id.localeCompare(b.run.id));
      expect(byId(site.runs)).toEqual(byId(feed));
      const byTitle = (list: any[]) =>
        [...list].sort((a, b) => a.title.localeCompare(b.title));
      expect(byTitle(site.flaky)).toEqual(byTitle(flakyTests(window)));
      const metrics = site.assessments
        .filter((a: any) => a.source === 'canary.ci-ready')
        .map((a: any) => a.metric);
      expect(metrics.sort()).toEqual([...CI_READY_METRICS].sort());
    },
  );

  it('is published at the path the package exports, with types', () => {
    const pkg = JSON.parse(
      readFileSync(
        new URL('../../../npm/package.json', import.meta.url),
        'utf8',
      ),
    );
    const entry = pkg.exports['./project-shapes'];
    for (const file of [entry.types, entry.default]) {
      // npm/agents is a copy of the repo's agents/, staged by the build.
      const source = new URL(`../../../${file.slice(2)}`, import.meta.url);
      expect(readFileSync(source, 'utf8'), file).toContain('projectShape');
    }
  });

  it.each([new Date(NOW) as any, null, NaN])(
    'refuses a clock that is not milliseconds: %s',
    (now) => {
      expect(() => projectShape('full', { now })).toThrow(/milliseconds/);
    },
  );

  it('refuses a name it does not have, listing those it does', () => {
    expect(() => projectShape('toString')).toThrow(/full, unit-only/);
  });
});
