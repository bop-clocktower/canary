/**
 * The three inventory-backed ci-ready checks (#957). Pure scoring: every input
 * is a parsed value or an abstain reason, so each rule is pinned without a
 * filesystem. The rule that matters most is the zero-denominator one -- an
 * empty inventory, or a scope nothing touches, is a skip, never a pass.
 */
import { describe, expect, it } from 'vitest';

import {
  type CriticalAreasInput,
  type InventoryInput,
  parseCriticalAreas,
  parseInventory,
  scoreInventoryChecks as scoreAt,
} from '../src/core/inventory-checks.js';
import { DEFAULT_MAX_AGE_DAYS, mapAgeCaveat } from '../src/core/map-age.js';
import type { TestInventory } from '../src/core/test-inventory.js';

type Depth = 0 | 1 | 2;

function inv(files: { target: string; depths: Depth[] }[]): TestInventory {
  return {
    schema_version: 1,
    generated: 'now',
    skipped: [],
    files: files.map((f, i) => ({
      path: `tests/f${i}.test.ts`,
      framework: 'vitest',
      targets: [f.target],
      tests: f.depths.map((depth, j) => ({
        name: `t${j}`,
        line: j + 1,
        depth,
      })),
    })),
  };
}

const KATANA_AREAS = new URL(
  '../../agents/skills/claude-code/katana/scripts/areas.mjs',
  import.meta.url,
);
const { mapFreshness } = (await import(KATANA_AREAS.href)) as {
  mapFreshness: (
    generated: unknown,
    now: Date,
    maxAgeDays: number,
  ) => { status: string };
};

const NOW = new Date('2026-12-29T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * DAY_MS).toISOString();

const ok = (inventory: TestInventory) => ({ ok: true as const, inventory });
const areas = (...paths: string[]) => ({
  ok: true as const,
  generated: daysAgo(1) as unknown,
  areas: paths.map((path, i) => ({ path, risk_score: 1 - i / 10 })),
});
const noAreas = {
  ok: false as const,
  reason: 'no .canary/critical-areas.json',
};

const scoreInventoryChecks = (i: InventoryInput, a: CriticalAreasInput) =>
  scoreAt(i, a, NOW);

function byName(checks: { name: string }[], name: string) {
  return checks.find((c) => c.name === name) as unknown as {
    verdict: string;
    reason: string;
    subjects?: string[];
  };
}

describe('parseInventory', () => {
  it('abstains, naming the producer, when the file is missing', () => {
    const r = parseInventory(null);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/canary inventory/);
  });

  it('abstains on invalid JSON and on an unsupported schema_version', () => {
    expect(parseInventory('{nope')).toMatchObject({ ok: false });
    const r = parseInventory(JSON.stringify({ schema_version: 99, files: [] }));
    expect(!r.ok && r.reason).toMatch(/schema_version/);
  });

  it('abstains on a hand-written files entry missing its tests or targets arrays', () => {
    const r = parseInventory(
      JSON.stringify({
        schema_version: 1,
        files: [{ path: 'tests/a.test.ts' }],
      }),
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/malformed files entry/);
  });

  it('accepts a v1 inventory', () => {
    const r = parseInventory(JSON.stringify(inv([])));
    expect(r.ok).toBe(true);
  });
});

describe('parseCriticalAreas', () => {
  it('abstains when missing, and when areas is not a list', () => {
    expect(parseCriticalAreas(null)).toMatchObject({ ok: false });
    expect(parseCriticalAreas('{"areas": 3}')).toMatchObject({ ok: false });
  });

  it('keeps the `generated` stamp, so a score can say how old the list is', () => {
    const generated = '2026-06-21T00:00:00Z';
    expect(
      parseCriticalAreas(JSON.stringify({ generated, areas: [] })),
    ).toEqual({ ok: true, areas: [], generated });
  });

  it('keeps the path and risk score of each area', () => {
    const r = parseCriticalAreas(
      JSON.stringify({ areas: [{ path: 'src/a.ts', risk_score: 0.5 }] }),
    );
    expect(r).toEqual({
      ok: true,
      areas: [{ path: 'src/a.ts', risk_score: 0.5 }],
    });
  });
});

describe('scoreInventoryChecks', () => {
  it('skips all three when the inventory is missing, naming the reason', () => {
    const checks = scoreInventoryChecks(
      { ok: false, reason: 'no inventory; run `canary inventory`' },
      areas('src/a.ts'),
    );
    expect(checks.map((c) => c.verdict)).toEqual(['skip', 'skip', 'skip']);
    for (const c of checks) expect(c.reason).toMatch(/canary inventory/);
  });

  it('treats an inventory with zero tests as an abstention, not a pass', () => {
    const checks = scoreInventoryChecks(ok(inv([])), areas('src/a.ts'));
    expect(checks.every((c) => c.verdict === 'skip')).toBe(true);
    expect(checks[0]!.reason).toMatch(/0 tests/);
  });

  it('scores suite-wide when there are no critical areas, and skips critical-paths', () => {
    const checks = scoreInventoryChecks(
      ok(inv([{ target: 'src/a', depths: [2, 2] }])),
      noAreas,
    );
    expect(byName(checks, 'coverage-depth').verdict).toBe('pass');
    expect(byName(checks, 'coverage-depth').reason).toMatch(/suite-wide/);
    expect(byName(checks, 'assertion-quality').verdict).toBe('pass');
    expect(byName(checks, 'critical-paths').verdict).toBe('skip');
  });

  it('coverage-depth fails when a critical area has depth 0, warns at depth 1', () => {
    const inventory = inv([
      { target: 'src/a', depths: [2] },
      { target: 'src/b', depths: [1] },
    ]);
    const warn = scoreInventoryChecks(
      ok(inventory),
      areas('src/a.ts', 'src/b.ts'),
    );
    expect(byName(warn, 'coverage-depth').verdict).toBe('warn');
    const fail = scoreInventoryChecks(
      ok(inventory),
      areas('src/a.ts', 'src/untested.ts'),
    );
    expect(byName(fail, 'coverage-depth').verdict).toBe('fail');
  });

  // #1751: "25 critical area(s): 4 at depth 0" with counts only gave nobody
  // anything to act on. The depth-0 areas are named in the reason and listed,
  // uncapped, in `subjects` for --json.
  it('coverage-depth names the areas at depth 0', () => {
    const fail = byName(
      scoreInventoryChecks(
        ok(inv([{ target: 'src/a', depths: [2] }])),
        areas('src/a.ts', 'src/untested.ts', 'src/gone.ts'),
      ),
      'coverage-depth',
    );
    expect(fail.reason).toContain(
      '3 critical area(s): 2 at depth 0 (src/untested.ts, src/gone.ts), 0 at depth 1, 1 at depth 2',
    );
    expect(fail.subjects).toEqual(['src/untested.ts', 'src/gone.ts']);
  });

  it('coverage-depth caps the names in its reason but never in subjects', () => {
    const many = Array.from({ length: 12 }, (_, i) => `src/u${i}.ts`);
    const fail = byName(
      scoreInventoryChecks(
        ok(inv([{ target: 'src/a', depths: [2] }])),
        areas('src/a.ts', ...many),
      ),
      'coverage-depth',
    );
    expect(fail.reason).toContain('src/u9.ts');
    expect(fail.reason).not.toContain('src/u10.ts');
    expect(fail.reason).toContain('and 2 more');
    expect(fail.subjects).toEqual(many);
  });

  it('coverage-depth lists no subjects when nothing is at depth 0', () => {
    const pass = byName(
      scoreInventoryChecks(
        ok(inv([{ target: 'src/a', depths: [2] }])),
        noAreas,
      ),
      'coverage-depth',
    );
    expect(pass.subjects).toBeUndefined();
  });

  it('assertion-quality warns on a minority of weak tests and fails on a majority', () => {
    const minority = inv([{ target: 'src/a', depths: [2, 2, 1] }]);
    expect(
      byName(scoreInventoryChecks(ok(minority), noAreas), 'assertion-quality')
        .verdict,
    ).toBe('warn');
    const majority = inv([{ target: 'src/a', depths: [2, 0, 1] }]);
    expect(
      byName(scoreInventoryChecks(ok(majority), noAreas), 'assertion-quality')
        .verdict,
    ).toBe('fail');
  });

  it('assertion-quality skips when no test touches any critical area', () => {
    const checks = scoreInventoryChecks(
      ok(inv([{ target: 'src/a', depths: [2] }])),
      areas('src/other.ts'),
    );
    expect(byName(checks, 'assertion-quality').verdict).toBe('skip');
  });

  it('critical-paths passes when every top-5 area is covered, warns at one gap, fails at two', () => {
    const inventory = inv([
      { target: 'src/a', depths: [1] },
      { target: 'src/b', depths: [2] },
    ]);
    const pass = scoreInventoryChecks(
      ok(inventory),
      areas('src/a.ts', 'src/b.ts'),
    );
    expect(byName(pass, 'critical-paths').verdict).toBe('pass');
    const warn = scoreInventoryChecks(
      ok(inventory),
      areas('src/a.ts', 'src/x.ts'),
    );
    expect(byName(warn, 'critical-paths').verdict).toBe('warn');
    const fail = scoreInventoryChecks(
      ok(inventory),
      areas('src/x.ts', 'src/y.ts', 'src/a.ts'),
    );
    expect(byName(fail, 'critical-paths').verdict).toBe('fail');
  });

  it('critical-paths only considers the 5 highest-risk areas', () => {
    const inventory = inv([{ target: 'src/a', depths: [2] }]);
    // Six areas: the lowest-risk one is uncovered but outside the top 5.
    const six = areas(
      'src/a.ts',
      'src/a.ts',
      'src/a.ts',
      'src/a.ts',
      'src/a.ts',
      'src/z.ts',
    );
    expect(
      byName(scoreInventoryChecks(ok(inventory), six), 'critical-paths')
        .verdict,
    ).toBe('pass');
  });
});

// The proof-first pilot: critical-paths passed on a risk list six months old
// and gave no hint of its age. The list ranks what was risky when it was
// written, so an old one cannot support an unqualified pass.
describe('critical-paths and the age of the risk list', () => {
  const covered = ok(inv([{ target: 'src/a', depths: [2] }]));
  const score = (generated: unknown, ...paths: string[]) =>
    byName(
      scoreInventoryChecks(covered, { ...areas(...paths), generated }),
      'critical-paths',
    );

  it('warns instead of passing when the list is old, naming its age and the remedy', () => {
    const r = score('2026-06-21T00:00:00Z', 'src/a.ts');
    expect(r.verdict).toBe('warn');
    expect(r.reason).toContain('0 of the top 1 area(s) uncovered');
    expect(r.reason).toContain('191 days old');
    expect(r.reason).toContain('canary critical-areas');
  });

  it('passes at the 30-day limit and warns one day past it', () => {
    expect(score(daysAgo(30), 'src/a.ts').verdict).toBe('pass');
    expect(score(daysAgo(30), 'src/a.ts').reason).not.toContain('old');
    expect(score(daysAgo(31), 'src/a.ts').verdict).toBe('warn');
  });

  it.each([
    ['missing', undefined],
    ['not a date', 'last summer'],
    ['in the future', daysAgo(-3)],
  ])('warns when the date is %s, since the age cannot be checked', (_, g) => {
    const r = score(g, 'src/a.ts');
    expect(r.verdict).toBe('warn');
    expect(r.reason).toMatch(/age of the risk list cannot be checked/);
  });

  it('never prints the raw stamp, which the repository wrote', () => {
    expect(score('FORGED\nready', 'src/a.ts').reason).not.toContain('FORGED');
  });

  it('keeps a fail a fail, and still names the age', () => {
    const r = score('2026-06-21T00:00:00Z', 'src/x.ts', 'src/y.ts');
    expect(r.verdict).toBe('fail');
    expect(r.reason).toContain('191 days old');
  });

  // katana cannot be imported by the engine, so the rule is written twice.
  // This holds the two together.
  it.each([
    undefined,
    null,
    7,
    'Nov 1 2026',
    '2026-12-01',
    '2026-12-01T10:00',
    '2026-12-01T10:00:00+02:00',
    daysAgo(0),
    daysAgo(30),
    daysAgo(31),
    daysAgo(-0.5),
    daysAgo(-1.5),
  ])('agrees with katana about %s', (generated) => {
    const katana = mapFreshness(generated, NOW, DEFAULT_MAX_AGE_DAYS);
    expect(mapAgeCaveat(generated, NOW) === null).toBe(
      katana.status === 'fresh',
    );
  });
});
