import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildFromRoot } from '../src/coverage-map/build.js';
import { COVERAGE_SCHEMA, toJson } from '../src/coverage-map/report/export.js';
import { renderMarkdown } from '../src/coverage-map/report/render.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'monorepo',
);
const NOW = '2026-12-22T00:00:00Z';
const r = buildFromRoot(FIXTURE, {
  runs: ['runs/web-e2e.run.json'],
  nowMs: Date.parse(NOW),
});
if (r.map === null) throw new Error(r.errors.join('\n'));
const map = r.map;
const runs = r.runs;

describe('renderMarkdown', () => {
  const md = renderMarkdown(map, runs);

  it('prints one results-read count with its --runs files, zero when no --runs was given (N10)', () => {
    expect(md).toContain(
      '- Results read: 2 (2 from 1 --runs file(s); 0 from 0 source(s))',
    );
    expect(md).not.toContain('Runs read');
    const bare = buildFromRoot(FIXTURE, { nowMs: Date.parse(NOW) });
    if (bare.map === null) throw new Error(bare.errors.join('\n'));
    expect(renderMarkdown(bare.map, bare.runs)).toContain(
      '- Results read: 0 (0 from 0 --runs file(s); 0 from 0 source(s))',
    );
  });

  it('prints every denominator up front', () => {
    expect(md).toContain(
      [
        '# Coverage map',
        '',
        '**0 of 1 journeys covered at every depth** (0 of 1 at every automated depth, manual left out)',
        '',
        "No result says what it ran against. Label a run with `canary history record --ran-against <live|fake-backend|mocked>`, or set the Playwright reporter's `ranAgainst` option.",
        '',
        '- Files listed: 18 (0 tracked files skipped in dependency directories)',
        '- Journeys: 1 (1 undeclared; 0 excluded, not counted)',
        '- Deployables: 5 (1 mapped; 2 unmapped; 2 exempt (package); 0 ignored); folded into an enclosing deployable: 0',
        '- Unclassified directories: 1 (1 not ignored; 0 ignored)',
        '- Endpoints: 5 (reachability not graded at this level)',
        '- Test files: 5; unplaced: 5; in ignored directories: 0',
        '- Manifest globs: 0 (0 matched nothing)',
      ].join('\n'),
    );
  });

  it('prints the journey grid', () => {
    expect(md).toContain(
      '| Journey | unit | api | ui_e2e | manual | perf | a11y |',
    );
    expect(md).toContain(
      '| member-login (undeclared) | gap | gap | covered (1 fresh) · files (1) | unknown (no catalog adapter) | gap | gap |',
    );
  });

  it('keeps the file count on an unknown cell that has tests (I7)', () => {
    const journeys = map.journeys.map((j) => ({
      ...j,
      graded: {
        ...j.graded,
        manual: { ...j.graded.manual, static: 'files' as const, tests: 2 },
      },
    }));
    expect(renderMarkdown({ ...map, journeys })).toContain(
      '| member-login (undeclared) | gap | gap | covered (1 fresh) · files (1) | unknown (no catalog adapter) · files (2) | gap | gap |',
    );
  });

  it('prints the grading counts after the P1 denominators (T2)', () => {
    expect(md).toContain(
      [
        '- Manifest globs: 0 (0 matched nothing)',
        '- Cells graded: 6 (live journeys x applicable depths; na and excluded cells not counted)',
        '- Results read: 2 (2 from 1 --runs file(s); 0 from 0 source(s)); on placed test files: 1; unjoinable paths: 0',
      ].join('\n'),
    );
  });

  it('abstains the headline when no journey is live (T3)', () => {
    const none = {
      ...map,
      journeys: [],
      headline: {
        coveredEveryDepth: null,
        coveredEveryAutomatedDepth: null,
        passedLive: null,
        journeys: 0,
        abstained: true,
      },
    };
    expect(renderMarkdown(none)).toContain(
      '**Headline: abstained** (0 journeys to grade; this is not a pass).',
    );
  });

  it('names an unknown suite level in the unplaced list (S3)', () => {
    const unplaced = [
      {
        file: 'apps/web/e2e/a.spec.ts',
        reason: 'unknown-level' as const,
        level: 'smoke',
      },
    ];
    expect(renderMarkdown({ ...map, unplaced })).toContain(
      '- apps/web/e2e/a.spec.ts: suite level not recognised ("smoke")',
    );
  });

  it('notes overlapping journey paths, and is silent when there are none (S1)', () => {
    expect(md).not.toContain('Overlapping paths');
    const overlaps = [
      { file: 'apps/web/e2e/a.spec.ts', journeys: ['login', 'profile'] },
    ];
    const out = renderMarkdown({ ...map, overlaps });
    expect(out).toContain(
      'Overlapping paths (1): apps/web/e2e/a.spec.ts (login, profile). The paths of more than one journey match these files, so each counts for every one of them.',
    );
  });

  it('notes unrecognised levels of placed files, and is silent when there are none (S3)', () => {
    expect(md).not.toContain('Unrecognised levels');
    const unrecognisedLevels = [
      { file: 'apps/web/e2e/a.spec.ts', levels: ['smoke', 'System'] },
    ];
    expect(renderMarkdown({ ...map, unrecognisedLevels })).toContain(
      'Unrecognised levels (1): apps/web/e2e/a.spec.ts (smoke, System). These files are placed at their recognised levels only; no alias maps the levels shown.',
    );
  });

  it('lists an ignored unclassified row under Ignored, not Unclassified', () => {
    const why = { path: 'tools/**', reason: 'Retired widget' };
    const out = renderMarkdown({
      ...map,
      unclassified: map.unclassified.map((u) => ({ ...u, ignored: why })),
    });
    expect(out).toContain(
      '- Deployables: 5 (1 mapped; 2 unmapped; 2 exempt (package); 0 ignored)',
    );
    expect(out).toContain(
      '- Unclassified directories: 1 (0 not ignored; 1 ignored)',
    );
    expect(out).toContain(
      'Ignored (1): tools/legacy-widget (unclassified; tools/\\*\\*: Retired widget). Listed by the manifest `ignore`; not counted as unmapped or unclassified.',
    );
    expect(out).not.toContain('Unclassified (');
  });

  it('flags unmapped and unclassified deployables', () => {
    expect(md).toContain('| console/admin | mfe | **unmapped** |');
    expect(md).toContain('| packages/ui | package | exempt (package) |');
    expect(md).toContain('Unmapped deployables (2): apps/api, console/admin.');
    expect(md).not.toContain('Ignored (');
  });

  it('lists ignored deployables with their reasons, apart from unmapped (I5)', () => {
    const why = { path: 'console/**', reason: 'Demo console' };
    const out = renderMarkdown({
      ...map,
      deployables: map.deployables.map((d) =>
        d.id === 'console/admin' ? { ...d, ignored: why } : d,
      ),
    });
    expect(out).toContain(
      '- Deployables: 5 (1 mapped; 1 unmapped; 2 exempt (package); 1 ignored)',
    );
    expect(out).toContain('| console/admin | mfe | ignored |');
    expect(out).toContain('Unmapped deployables (1): apps/api.');
    expect(out).toContain(
      'Ignored (1): console/admin (console/\\*\\*: Demo console). Listed by the manifest `ignore`; not counted as unmapped or unclassified.',
    );
    expect(md).toContain(
      'Unclassified (1): tools/legacy-widget (webpack.config.js).',
    );
  });

  it('adds the deployable breakdown up to the total (N7)', () => {
    const why = { path: 'tools/**', reason: 'Retired widget' };
    const extra = ['tools/a', 'tools/b'].map((id) => ({
      id,
      markers: ['Procfile'],
      ignored: why,
    }));
    const out = renderMarkdown({
      ...map,
      unclassified: [
        ...map.unclassified.map((u) => ({ ...u, ignored: why })),
        ...extra,
      ],
    });
    expect(out).toContain(
      '- Deployables: 5 (1 mapped; 2 unmapped; 2 exempt (package); 0 ignored)',
    );
    expect(out).toContain(
      '- Unclassified directories: 3 (0 not ignored; 3 ignored)',
    );
  });

  it('counts and lists directories folded into an enclosing deployable (T1)', () => {
    const out = renderMarkdown({
      ...map,
      folded: [
        { id: 'apps/web/e2e', into: 'apps/web' },
        { id: 'apps/web/src/esm', into: 'apps/web' },
      ],
    });
    expect(out).toContain(
      '- Deployables: 5 (1 mapped; 2 unmapped; 2 exempt (package); 0 ignored); folded into an enclosing deployable: 2',
    );
    expect(out).toContain(
      'Folded into an enclosing deployable (2): apps/web/e2e (into apps/web); apps/web/src/esm (into apps/web). A package.json with no bin, main or exports inside another deployable is part of it, so its files count there.',
    );
    expect(md).not.toContain('Folded into an enclosing deployable (');
  });

  it('counts the tracked files skipped by dependency directory (N1, N9)', () => {
    const out = renderMarkdown({
      ...map,
      skippedTracked: [
        { dir: 'node_modules', files: 3 },
        { dir: 'vendor', files: 1 },
      ],
    });
    expect(out).toContain(
      '- Files listed: 18 (4 tracked files skipped in dependency directories: node\\_modules 3, vendor 1)',
    );
  });

  it('lists test files in ignored directories with their rule, not as unplaced (N5)', () => {
    const why = { path: 'console/**', reason: 'Demo console' };
    const out = renderMarkdown({
      ...map,
      ignoredTests: [{ file: 'console/admin/app/a.test.js', ignored: why }],
    });
    expect(out).toContain(
      '- Test files: 5; unplaced: 5; in ignored directories: 1',
    );
    expect(out).toContain(
      [
        '## Test files in ignored directories (1)',
        '',
        '- console/admin/app/a.test.js (console/\\*\\*: Demo console)',
      ].join('\n'),
    );
  });

  it('warns about every manifest glob that matched nothing (N5, N6)', () => {
    const out = renderMarkdown({
      ...map,
      pathMatches: [
        { journey: 'login', path: 'apps/web/e2e/**', files: 2 },
        { journey: 'checkout', path: 'apps/web/e2e/checkout/**', files: 0 },
      ],
      ignoreMatches: [
        { path: 'examples/**', reason: 'Examples', rows: 0 },
        { path: 'tools/**', reason: 'Retired widget', rows: 1 },
      ],
    });
    expect(out).toContain('- Manifest globs: 4 (2 matched nothing)');
    expect(out).toContain(
      [
        '## Globs that matched nothing (2)',
        '',
        '- journey checkout paths "apps/web/e2e/checkout/\\*\\*": matched 0 files',
        '- ignore "examples/\\*\\*" (Examples): matched 0 deployable or unclassified directories',
      ].join('\n'),
    );
    expect(md).not.toContain('## Globs that matched nothing');
  });

  it('lists unplaced items with their reason', () => {
    expect(md).toContain('## Unplaced (5)');
    expect(md).toContain('- apps/web/lib/points.test.ts: no journey');
    expect(md).toContain(
      '- apps/web/e2e/reset.spec.ts ("member resets a password"): result names a file not in the tree',
    );
  });
});

describe('toJson', () => {
  const json = toJson(map, runs) as Record<string, unknown>;

  it('derives abstained from the outcome: false for a mapped payload, true exactly on a zero denominator (N4)', () => {
    expect(json.abstained).toBe(false);
    const empty = toJson({ ...map, journeys: [], deployables: [] }) as {
      checked: number;
      abstained: boolean;
    };
    expect(empty.checked).toBe(0);
    expect(empty.abstained).toBe(true);
  });

  it('carries the schema id and the denominators', () => {
    expect(json.schema).toBe(COVERAGE_SCHEMA);
    expect(json).not.toHaveProperty('static');
    expect(json.denominator).toEqual({
      journeys: 1,
      excludedJourneys: 0,
      undeclaredJourneys: 1,
      filesListed: 18,
      skippedTracked: 0,
      deployables: 5,
      folded: 0,
      mapped: 1,
      unmapped: 2,
      exempt: 2,
      ignoredDeployables: 0,
      ignored: 0,
      unclassified: 1,
      ignoredUnclassified: 0,
      endpoints: 5,
      finderFailures: 0,
      testFiles: 5,
      unplaced: 5,
      ignoredTests: 0,
      overlappingPaths: 0,
      unrecognisedLevels: 0,
      manifestGlobs: 0,
      unmatchedGlobs: 0,
      runsRead: 1,
      resultsRead: 2,
      cellsGraded: 6,
      unmappedEndpoints: null,
    });
    expect(json.folded).toEqual([]);
    expect(json.skippedTracked).toEqual([]);
    expect(json.ignoredTests).toEqual([]);
    expect(json.pathMatches).toEqual([]);
    expect(json.ignoreMatches).toEqual([]);
  });

  it('counts globs that matched nothing and ignored test files (N5, N6)', () => {
    const why = { path: 'console/**', reason: 'Demo console' };
    const out = toJson({
      ...map,
      ignoredTests: [{ file: 'console/admin/app/a.test.js', ignored: why }],
      pathMatches: [{ journey: 'x', path: 'a/**', files: 0 }],
      ignoreMatches: [{ ...why, rows: 0 }],
    }) as { denominator: Record<string, number> };
    expect(out.denominator.ignoredTests).toBe(1);
    expect(out.denominator.manifestGlobs).toBe(2);
    expect(out.denominator.unmatchedGlobs).toBe(2);
  });

  it('counts and lists folded directories (T1)', () => {
    const folded = [{ id: 'packages/stub', into: '.' }];
    const out = toJson({ ...map, folded }) as {
      denominator: Record<string, number>;
      folded: unknown;
    };
    expect(out.denominator.folded).toBe(1);
    expect(out.denominator.deployables).toBe(5);
    expect(out.folded).toEqual(folded);
  });

  it('counts files with unrecognised levels in the denominator (S3)', () => {
    const unrecognisedLevels = [
      { file: 'apps/web/e2e/a.spec.ts', levels: ['smoke'] },
    ];
    const out = toJson({ ...map, unrecognisedLevels }) as {
      denominator: Record<string, number>;
      unrecognisedLevels: unknown;
    };
    expect(out.denominator.unrecognisedLevels).toBe(1);
    expect(out.unrecognisedLevels).toEqual(unrecognisedLevels);
  });

  it('counts ignored deployables apart from unmapped ones (I5)', () => {
    const why = { path: 'console/**', reason: 'Demo console' };
    const ignoring = {
      ...map,
      deployables: map.deployables.map((d) =>
        d.id === 'console/admin' ? { ...d, ignored: why } : d,
      ),
    };
    const out = toJson(ignoring) as {
      denominator: Record<string, number>;
      deployables: { id: string; ignored: unknown }[];
    };
    expect(out.denominator.deployables).toBe(5);
    expect(out.denominator.unmapped).toBe(1);
    expect(out.denominator.ignored).toBe(1);
    expect(
      out.deployables.find((d) => d.id === 'console/admin')?.ignored,
    ).toEqual(why);
  });

  it('counts an ignored unclassified row as ignored, not unclassified', () => {
    const why = { path: 'tools/**', reason: 'Retired widget' };
    const out = toJson({
      ...map,
      unclassified: map.unclassified.map((u) => ({ ...u, ignored: why })),
    }) as {
      denominator: Record<string, number>;
      unclassified: { id: string; ignored: unknown }[];
    };
    expect(out.denominator.ignored).toBe(1);
    expect(out.denominator.ignoredDeployables).toBe(0);
    expect(out.denominator.ignoredUnclassified).toBe(1);
    expect(out.denominator.unclassified).toBe(0);
    expect(out.unclassified[0]?.ignored).toEqual(why);
  });

  it('prints the unmapped-endpoint count as null: not graded until P3', () => {
    expect(
      (json.denominator as Record<string, unknown>).unmappedEndpoints,
    ).toBeNull();
  });
});
