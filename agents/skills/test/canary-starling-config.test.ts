// canary-site.config.json's showcase keys, and what they do to a feed (#1151,
// showcase phase 2, criteria 7-9).
import { describe, expect, it } from 'vitest';
import {
  fillFeatures,
  parseConfig,
} from '../claude-code/canary-starling/scripts/config.mjs';
import { composeFeed } from '../claude-code/canary-starling/scripts/feed.mjs';
import { registerRows } from '../claude-code/canary-starling/scripts/register.mjs';
import { historyToRun } from '../claude-code/canary-starling/scripts/runs.mjs';
import { globToRegExp } from '../lib/globs.mjs';
import { globToRegExp as reporterGlob } from '../../../npm/src/reporters/ingest/entry/globs.js';
import { NOW, SCOPE, iso, result, runRecord } from './site-feed-builders.js';

const parse = (over: Record<string, unknown> = {}) =>
  parseConfig({ scope: SCOPE, ...over });

describe('parseConfig: the showcase keys', () => {
  it('declares nothing when a config predates them', () => {
    expect(parse({ suites: ['ts-engine'] })).toEqual({
      scope: SCOPE,
      suites: [{ scope: SCOPE, suite: 'ts-engine' }],
      features: null,
      featureMap: [],
      tagGroups: null,
      notApplicable: null,
    });
  });

  it('reads a suite as a name or as a name with a level', () => {
    expect(
      parse({ suites: ['a', { suite: 'b', level: 'unit' }, { suite: 'c' }] })
        .suites,
    ).toEqual([
      { scope: SCOPE, suite: 'a' },
      { scope: SCOPE, suite: 'b', level: 'unit' },
      { scope: SCOPE, suite: 'c' },
    ]);
  });

  it('reads a null level as none declared', () => {
    expect(parse({ suites: [{ suite: 'a', level: null }] }).suites).toEqual([
      { scope: SCOPE, suite: 'a' },
    ]);
  });

  it('carries only the contract’s fields: the feed is public, a config may not be', () => {
    const owner = 'jane';
    const parsed = parse({
      owner,
      suites: [{ suite: 'a', level: 'unit', owner }],
      features: [{ slug: 'a', name: 'A', owner }],
      tagGroups: [{ prefix: 'a', label: 'A', owner }],
      notApplicable: [{ item: 'level', reason: 'A', owner }],
    });
    expect(JSON.stringify(parsed)).not.toContain(owner);
  });

  it('names a key it does not know, at the top and in a suite', () => {
    const notes: string[] = [];
    parseConfig(
      {
        scope: SCOPE,
        tag_groups: [],
        featuremap: {},
        suites: ['a', { suite: 'b', lvl: 'unit' }],
      },
      notes,
    );
    expect(notes).toEqual([
      'canary-site.config.json: ignored unknown key tag_groups',
      'canary-site.config.json: ignored unknown key featuremap',
      'canary-site.config.json: ignored unknown key suites[1].lvl',
    ]);
  });

  it.each([
    ['suites', [{ level: 'unit' }], /suites\[0\]/],
    ['suites', [{ suite: 'a', level: 3 }], /suites\[0\]/],
    ['suites', [null], /suites\[0\]/],
    ['suites', 'a', /suites/],
    ['features', [{ slug: 'a' }], /features\[0\]\.name/],
    ['features', {}, /features must be a list/],
    ['features', [null], /features\[0\]\.slug/],
    ['tagGroups', [{ prefix: ' ', label: 'x' }], /tagGroups\[0\]\.prefix/],
    ['notApplicable', [{ item: 'level' }], /notApplicable\[0\]\.reason/],
    ['featureMap', ['a'], /featureMap must be an object/],
    ['featureMap', { 'a/**': 3 }, /featureMap\["a\/\*\*"\]/],
    ['featureMap', { 'a/**': [''] }, /featureMap\["a\/\*\*"\]/],
    ['featureMap', { 'a/{b,c}/**': ['x'] }, /unsupported/],
    ['featureMap', { 'a/[bc]/**': ['x'] }, /unsupported/],
  ])('refuses %s %j, naming the key', (key, value, message) => {
    expect(() => parse({ [key]: value })).toThrow(message);
  });
});

describe('fillFeatures (criterion 7)', () => {
  const map = parse({
    featureMap: { 'test/a/**': 'first', 'test/**': ['second', 'third'] },
  }).featureMap;
  const filled = (over: Record<string, unknown>) =>
    fillFeatures(runRecord({ results: [result(over)] }), map).results![0]
      .features;

  it('gives a silent result the first matching entry, a bare string being one slug', () => {
    expect(filled({ file: 'test/a/x.test.ts' })).toEqual(['first']);
    expect(filled({ file: 'test/b.test.ts' })).toEqual(['second', 'third']);
  });

  it.each([[[]], [['own']]])('never changes a result that says %j', (own) => {
    expect(filled({ file: 'test/a/x.test.ts', features: own })).toEqual(own);
  });

  it('adds no key where nothing matches, and leaves a run without results alone', () => {
    const run = fillFeatures(
      runRecord({ results: [result({ file: 'src/x.ts' })] }),
      map,
    );
    expect(run.results![0]).not.toHaveProperty('features');
    expect(fillFeatures(runRecord(), map).results).toBeNull();
  });

  it('keeps [] from the map, which is an answer', () => {
    const none = parse({ featureMap: { '**': [] } }).featureMap;
    const run = fillFeatures(runRecord({ results: [result()] }), none);
    expect(run.results![0].features).toEqual([]);
  });
});

describe('the glob rules are the reporter’s', () => {
  const globs = [
    'ts/**',
    '**/a.ts',
    'a/*.ts',
    'a/?.ts',
    'a.b+(c)/**/d',
    '**',
    'r/$id/^x|y/*',
  ];
  const files = [
    'ts/x/y.ts',
    'a.ts',
    'q/a.ts',
    'a/b.ts',
    'a/bb.ts',
    'a/b/c.ts',
    'r/$id/^x|y/z',
  ];
  it.each(globs)('%s', (glob) => {
    expect(globToRegExp(glob).source).toBe(reporterGlob(glob).source);
    for (const f of files)
      expect(globToRegExp(glob).test(f)).toBe(reporterGlob(glob).test(f));
  });
});

const compose = (config: Record<string, unknown>) =>
  composeFeed({
    config: parse(config),
    runs: [runRecord({ results: [result()] })],
    flaky: [],
    assessments: [],
    register: [],
    now: iso(NOW),
  });

describe('composeFeed with the showcase keys', () => {
  it('carries every declared list, and the feed validates', () => {
    const { doc, errors } = compose({
      suites: [{ suite: 'ts-engine', level: 'unit' }],
      features: [{ slug: 'cart', name: 'Cart', owner: 'not carried' }],
      tagGroups: [{ prefix: 'case', label: 'Manual cases' }],
      notApplicable: [{ item: 'quarantine', reason: 'No skipped tests.' }],
    });
    expect(errors).toEqual([]);
    expect(doc).toMatchObject({
      suites: [{ suite: 'ts-engine', level: 'unit' }],
      tag_groups: [{ prefix: 'case', label: 'Manual cases' }],
      not_applicable: [{ item: 'quarantine', reason: 'No skipped tests.' }],
    });
    // Only the contract's fields reach a public feed.
    expect(doc.features).toEqual([{ slug: 'cart', name: 'Cart' }]);
  });

  it('writes null for a list nobody declared', () => {
    const { doc, errors } = compose({});
    expect(errors).toEqual([]);
    expect(doc).toMatchObject({
      features: null,
      tag_groups: null,
      not_applicable: null,
    });
  });

  it('refuses an unknown standard item and a repeated slug', () => {
    const f = { slug: 'a', name: 'A' };
    expect(
      compose({ notApplicable: [{ item: 'nope', reason: 'x' }] }).errors,
    ).not.toEqual([]);
    expect(compose({ features: [f, f] }).errors).not.toEqual([]);
  });
});

describe('history tags (criterion 8)', () => {
  const tagsOf = (tags: unknown) => {
    const { run } = historyToRun(
      {
        run_id: 'r1',
        suite: 's',
        timestamp: iso(NOW),
        duration_ms: 1000,
        tests: [{ test_name: 'a', test_file: 'a.ts', status: 'passed', tags }],
      },
      SCOPE,
    );
    return run!.results![0].tags;
  };

  it('reach the feed in the form the reporter sends', () => {
    expect(tagsOf(['case:ABC-1', '@smoke'])).toEqual(['case:ABC-1', 'smoke']);
  });

  it('lists a tag once, and drops what the contract would refuse', () => {
    expect(tagsOf(['a', '@a', '', ' ', '@', 3])).toEqual(['a']);
    expect(tagsOf(undefined)).toEqual([]);
    expect(tagsOf('smoke')).toEqual([]);
  });

  it('never carries a free-text reason, which the store does not redact', () => {
    expect(
      tagsOf([
        'reason:see token=planted-credential',
        '@Reason: x',
        '@@reason:x',
        '@ reason:x',
        ' @ @reason : x',
        'smoke',
      ]),
    ).toEqual(['smoke']);
  });
});

describe('quarantine expiry (criterion 9)', () => {
  const row = (expiry?: unknown) => ({
    test: 'adds',
    file: 'tests/cart.test.ts',
    kind: 'skipped',
    commit: 'abc1234',
    date: iso(NOW),
    reason: 'chore: skip cart',
    expiry,
  });

  it('carries a real date, with no note', () => {
    const out = registerRows([row('2026-12-31')], SCOPE);
    expect(out.rows[0].expires_on).toBe('2026-12-31');
    expect(out.unreadable).toEqual([]);
  });

  it.each([undefined, '', null])('reads %j as no date recorded', (expiry) => {
    const out = registerRows([row(expiry)], SCOPE);
    expect(out.rows[0].expires_on).toBeNull();
    expect(out.unreadable).toEqual([]);
  });

  it.each([
    '2026-02-30',
    'next week',
    '2026-12-31T00:00:00Z',
    20261231,
    0,
    false,
  ])('keeps a row whose expiry is %j, as null, and names it', (expiry) => {
    const out = registerRows([row(expiry)], SCOPE);
    expect(out.skipped).toEqual([]);
    expect(out.rows[0].expires_on).toBeNull();
    expect(out.unreadable).toHaveLength(1);
    expect(out.unreadable[0]).toContain('tests/cart.test.ts :: adds');
    expect(out.unreadable[0]).toContain(JSON.stringify(expiry));
  });
});
