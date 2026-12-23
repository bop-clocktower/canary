/**
 * The optional fields the QA site showcase adds to canary.run/1 and
 * canary.site/1 (#1151, qa-site-showcase phase 1). Absent always means "not
 * reported", so every document valid before them stays valid (criterion 1).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from 'vitest';

import { validateDocument } from '../lib/contracts/document.mjs';

type Doc = Record<string, any>;
const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'contracts',
);
const fixture = (name: string): Doc =>
  JSON.parse(
    fs.readFileSync(path.join(FIXTURES, `${name}.valid.json`), 'utf8'),
  );

/** The paths refused once `edit` has changed the valid fixture. */
function refused(layer: string, edit: (doc: Doc) => void): string[] {
  const doc = fixture(layer);
  edit(doc);
  return validateDocument(doc, { layer }).errors.map((e) => e.path);
}

describe('the documented example of every optional field', () => {
  it.each(['run', 'site'])('%s: is valid', (layer) => {
    const doc = fixture(`${layer}.optional-fields`);
    expect(validateDocument(doc, { layer }).errors).toEqual([]);
  });
});

describe('run: what a suite says it covers', () => {
  it('still accepts the fixture written before these fields (crit 1)', () => {
    expect(refused('run', () => {})).toEqual([]);
  });

  it('accepts a level, features (also []) and a description', () => {
    const errors = refused('run', (doc) => {
      doc.run.level = 'e2e';
      doc.results[0].features = ['checkout'];
      doc.results[0].description = 'Pays with a card saved earlier.';
      doc.results[1].features = [];
      doc.results[1].description = null;
    });
    expect(errors).toEqual([]);
  });

  it('accepts a null level: the suite has none', () => {
    expect(refused('run', (doc) => (doc.run.level = null))).toEqual([]);
  });

  it.each([
    ['a bare string', 'checkout', 'results[0].features'],
    ['a blank slug', [''], 'results[0].features[0]'],
    ['null', null, 'results[0].features'],
  ])('refuses features given as %s', (_label, features, where) => {
    const errors = refused('run', (doc) => {
      doc.results[0].features = features;
    });
    expect(errors).toEqual([where]);
  });

  it('refuses a level that is not text', () => {
    expect(refused('run', (doc) => (doc.run.level = 3))).toEqual(['run.level']);
  });

  it('refuses a blank description', () => {
    const errors = refused('run', (doc) => {
      doc.results[0].description = '';
    });
    expect(errors).toEqual(['results[0].description']);
  });
});

describe('site: what a feed can declare', () => {
  it('still accepts the fixture written before these fields (crit 1)', () => {
    expect(refused('site', () => {})).toEqual([]);
  });

  it('accepts a feed that carries every new field', () => {
    const errors = refused('site', (doc) => {
      doc.suites[0].level = 'unit';
      doc.features = [
        { slug: 'guardian', name: 'PR guardian' },
        { slug: 'history', name: 'Run history' },
      ];
      doc.tag_groups = [
        { prefix: 'case', label: 'Manual cases' },
        { prefix: 'promo', label: 'Promotions' },
      ];
      doc.not_applicable = [
        { item: 'quarantine', reason: 'No skipped tests.' },
      ];
      doc.sample = true;
      doc.register[0].expires_on = '2028-02-29';
    });
    expect(errors).toEqual([]);
  });

  it('accepts null wherever null means "not declared"', () => {
    const errors = refused('site', (doc) => {
      doc.suites[0].level = null;
      doc.features = null;
      doc.tag_groups = null;
      doc.not_applicable = null;
      doc.register[0].expires_on = null;
    });
    expect(errors).toEqual([]);
  });

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', 'soon', 20260230])(
    'refuses expires_on %s, once (crit 6)',
    (value) => {
      const errors = refused('site', (doc) => {
        doc.register[0].expires_on = value;
      });
      expect(errors).toEqual(['register[0].expires_on']);
    },
  );

  it('refuses a repeated feature slug, naming the repeat', () => {
    const errors = refused('site', (doc) => {
      doc.features = [
        { slug: 'guardian', name: 'PR guardian' },
        { slug: 'guardian', name: 'Guardian' },
      ];
    });
    expect(errors).toEqual(['features[1].slug']);
  });

  it('refuses a repeated tag prefix, naming the repeat', () => {
    const errors = refused('site', (doc) => {
      doc.tag_groups = [
        { prefix: 'case', label: 'Manual cases' },
        { prefix: 'case', label: 'Cases' },
      ];
    });
    expect(errors).toEqual(['tag_groups[1].prefix']);
  });

  it('leaves a malformed declaration to the schema, with no second error', () => {
    const errors = refused('site', (doc) => {
      doc.features = [null, { slug: 3, name: 'a' }, { slug: 3, name: 'b' }];
      doc.tag_groups = 'case';
    });
    expect(errors).toEqual([
      'features[0]',
      'features[1].slug',
      'features[2].slug',
      'tag_groups',
    ]);
  });

  it.each([
    ['no reason', { item: 'quarantine' }, 'not_applicable[0].reason'],
    [
      'a blank reason',
      { item: 'quarantine', reason: ' ' },
      'not_applicable[0].reason',
    ],
    [
      'an unknown item',
      { item: 'vibes', reason: 'None.' },
      'not_applicable[0].item',
    ],
  ])(
    'refuses a not_applicable entry with %s (crit 28)',
    (_label, entry, where) => {
      const errors = refused('site', (doc) => {
        doc.not_applicable = [entry];
      });
      expect(errors).toEqual([where]);
    },
  );

  it.each([
    'suites',
    'level',
    'features',
    'collected',
    'descriptions',
    'quarantine',
    'measures',
  ])('knows the reporting standard item %s', (item) => {
    const errors = refused('site', (doc) => {
      doc.not_applicable = [{ item, reason: 'Not for this project.' }];
    });
    expect(errors).toEqual([]);
  });

  it('refuses sample given as text', () => {
    expect(refused('site', (doc) => (doc.sample = 'yes'))).toEqual(['sample']);
  });
});

describe('cross-record warnings (#1151)', () => {
  const warned = (change: (doc: Doc) => void) => {
    const doc = fixture('site');
    change(doc);
    const res = validateDocument(doc);
    // A warning never refuses: producers that passed before still pass.
    expect(res).toMatchObject({ valid: true, errors: [] });
    return res.warnings;
  };

  it('a consistent feed has none', () => {
    expect(warned(() => {})).toEqual([]);
  });

  it("warns on a run whose scope is missing from scopes, and only that run's", () => {
    expect(
      warned((d) => {
        d.runs[0].scope = { id: 'canary', env: 'nightly' };
      }),
    ).toEqual([
      { path: 'runs[0].scope', message: 'canary/nightly is not in scopes' },
      {
        path: 'runs[0].results',
        message: expect.stringContaining('latest run of suite "ts-engine"'),
      },
    ]);
  });

  it("warns when a suite's latest run carries no results, whatever the row order", () => {
    const drop = (d: Doc) => {
      d.runs[1].results = null;
    };
    expect(warned(drop).map((w) => w.path)).toEqual(['runs[1].results']);
    expect(
      warned((d) => {
        drop(d);
        d.runs.reverse();
      }).map((w) => w.path),
    ).toEqual(['runs[0].results']);
  });

  it('judges a sharded run as one run: an earlier shard without results warns', () => {
    expect(
      warned((d) => {
        const [old, latest] = d.runs;
        latest.run.shard = { index: 2, total: 2 };
        latest.run.id = '9002-1-s2of2';
        const first = structuredClone(latest);
        first.run.shard.index = 1;
        first.run.id = '9002-1-s1of2';
        first.run.finished_at = '2026-10-05T10:01:00Z';
        first.results = null;
        d.runs = [old, first, latest];
      }).map((w) => w.path),
    ).toEqual(['runs[1].results']);
  });

  it('compares finish times as instants, not as text', () => {
    // 09:30-05:00 is 14:30Z, later than 10:04Z though it sorts before it.
    expect(
      warned((d) => {
        d.runs[0].run.finished_at = '2026-10-05T09:30:00-05:00';
      }).map((w) => w.path),
    ).toEqual(['runs[0].results']);
  });

  it('warns when flaky_runs is above window_runs, not when equal', () => {
    const flaky = (n: number) => (d: Doc) => {
      d.flaky[0].flaky_runs = n;
    };
    expect(warned(flaky(30))).toEqual([]);
    expect(warned(flaky(31))).toEqual([
      { path: 'flaky[0].flaky_runs', message: 'is 31 but window_runs is 30' },
    ]);
  });

  it('a refused feed reports its errors only', () => {
    const doc = fixture('site');
    doc.flaky[0].flaky_runs = 31;
    doc.scopes = 'canary';
    expect(validateDocument(doc)).toMatchObject({ valid: false, warnings: [] });
  });
});
