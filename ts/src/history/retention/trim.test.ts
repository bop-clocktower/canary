import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NdjsonHistoryStore } from '../ndjson-store.js';
import { SCHEMA_VERSION } from '../record.js';
import { trimStoreToNewest } from './trim.js';

// The one seam a crash mid-write needs: everything else is the real fs.
const fsFail = vi.hoisted(() => ({ rename: false }));
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    renameSync: (from: string, to: string) => {
      if (fsFail.rename) throw new Error('disk full');
      real.renameSync(from, to);
    },
  };
});

let dir: string;

function writeHistory(lines: object[], raw?: string): string {
  const path = join(dir, 'history-v2.jsonl');
  const body = raw ?? lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  writeFileSync(path, body, 'utf-8');
  return path;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canary-trim-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

// #1024: retention. `pushRun` stays append-only and unbounded -- the trim is a
// separate, caller-invoked operation, so nothing a consumer records is dropped
// behind their back. These pin the boundary (a store at exactly `keep` is
// untouched) because an off-by-one here silently deletes a run a reader wanted.
describe('trimStoreToNewest', () => {
  function runsAt(count: number, from = 1): object[] {
    return Array.from({ length: count }, (_, i) => ({
      run_id: `r${from + i}`,
      suite: 'api',
      schema_version: SCHEMA_VERSION,
      timestamp: `2026-09-${String(from + i).padStart(2, '0')}T00:00:00Z`,
    }));
  }

  it('is a no-op on a missing file rather than throwing', () => {
    expect(trimStoreToNewest(join(dir, 'missing.jsonl'), 50)).toEqual({
      before: 0,
      after: 0,
      removed: 0,
      undated: 0,
    });
  });

  it('leaves a store BELOW the keep count byte-identical', () => {
    const path = writeHistory(runsAt(3));
    const before = readFileSync(path, 'utf-8');

    expect(trimStoreToNewest(path, 50)).toEqual({
      before: 3,
      after: 3,
      removed: 0,
      undated: 0,
    });
    expect(readFileSync(path, 'utf-8')).toBe(before);
  });

  // The boundary: a store of exactly `keep` must lose nothing AND must not be
  // rewritten at all -- the failure mode guarded is a `<` that should be `<=`.
  //
  // The bytes here are deliberately NOT what a rewrite would produce (blank
  // lines between rows). A canonical fixture survives the off-by-one unchanged
  // and the test passes over the bug -- probed by mutating `<=` to `<`, which
  // this catches and a canonical fixture did not.
  it('leaves a store at EXACTLY the keep count byte-identical', () => {
    const noisy =
      runsAt(10)
        .map((l) => JSON.stringify(l))
        .join('\n\n') + '\n\n';
    const path = writeHistory([], noisy);

    expect(trimStoreToNewest(path, 10)).toEqual({
      before: 10,
      after: 10,
      removed: 0,
      undated: 0,
    });
    expect(readFileSync(path, 'utf-8')).toBe(noisy);
  });

  it('keeps the newest `keep` runs when the store is ABOVE the count', () => {
    const path = writeHistory(runsAt(14));

    expect(trimStoreToNewest(path, 10)).toEqual({
      before: 14,
      after: 10,
      removed: 4,
      undated: 0,
    });
    expect(new NdjsonHistoryStore(path).readAll().map((r) => r.run_id)).toEqual(
      ['r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14'],
    );
  });

  // Same rule `queryFlaky` and `querySummary` already apply (#604): "newest"
  // means TIME order, not append order. A backfilled older run appended last
  // must not survive a trim that drops a genuinely newer one.
  it('ranks by timestamp, not by position in the file', () => {
    const path = writeHistory([
      { run_id: 'newest', suite: 'api', timestamp: '2026-09-30T00:00:00Z' },
      { run_id: 'oldest', suite: 'api', timestamp: '2026-09-01T00:00:00Z' },
      { run_id: 'middle', suite: 'api', timestamp: '2026-09-15T00:00:00Z' },
    ]);

    expect(trimStoreToNewest(path, 2).removed).toBe(1);
    expect(
      new Set(new NdjsonHistoryStore(path).readAll().map((r) => r.run_id)),
    ).toEqual(new Set(['middle', 'newest']));
  });

  // Rewriting from the PARSED record would drop any field this version does not
  // model -- a silent data loss on a store written by a newer canary. The
  // surviving lines must be the original bytes.
  it('preserves each surviving row as its original bytes', () => {
    const path = writeHistory(
      [],
      '{"run_id":"a","timestamp":"2026-09-01T00:00:00Z"}\n' +
        '{"run_id":"b","timestamp":"2026-09-02T00:00:00Z","a_field_we_do_not_model":42}\n',
    );

    trimStoreToNewest(path, 1);
    expect(readFileSync(path, 'utf-8')).toBe(
      '{"run_id":"b","timestamp":"2026-09-02T00:00:00Z","a_field_we_do_not_model":42}\n',
    );
  });

  it('keeps countRuns() honest after a trim', () => {
    const path = writeHistory(runsAt(20));
    trimStoreToNewest(path, 12);
    expect(new NdjsonHistoryStore(path).countRuns()).toBe(12);
  });

  // #2084: compared as text, `+09:00` and `Z` sort by their local digits.
  describe('orders by instant, not by text', () => {
    const kept = (keep: number, ...times: unknown[]): string[] => {
      const path = writeHistory(
        times.map((timestamp, i) => ({ run_id: `r${i}`, timestamp })),
      );
      trimStoreToNewest(path, keep);
      return readFileSync(path, 'utf-8')
        .trim()
        .split('\n')
        .map((l) => (JSON.parse(l) as { run_id: string }).run_id);
    };

    it('across offsets', () => {
      // r0 is 2026-08-31T20:00Z, four hours before r1.
      expect(
        kept(1, '2026-09-01T05:00:00+09:00', '2026-09-01T00:00:00Z'),
      ).toEqual(['r1']);
    });

    it('across Z, +00:00, fractions and no zone at all', () => {
      vi.stubEnv('TZ', 'Asia/Tokyo'); // a zoneless time must not read as local
      expect(kept(1, '2026-09-01T00:00:01Z', '2026-09-01T00:00:00Z')).toEqual([
        'r0',
      ]);
      expect(
        kept(1, '2026-09-01T00:00:00.500+00:00', '2026-09-01T00:00:00Z'),
      ).toEqual(['r0']);
      expect(
        kept(1, '2026-09-01T00:00:01.123456', '2026-09-01T00:00:00Z'),
      ).toEqual(['r0']);
      expect(kept(1, '2026-09-01T00:00:00', '2026-09-01T00:00:01Z')).toEqual([
        'r1',
      ]);
    });

    it('keeps the later line on a tie, however the instant is written', () => {
      expect(
        kept(1, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00+00:00'),
      ).toEqual(['r1']);
      expect(
        kept(1, '2026-09-01T00:00:00+00:00', '2026-09-01T00:00:00Z'),
      ).toEqual(['r1']);
    });

    // Such a run may be the newest, so its age is never guessed at.
    it.each([
      ['20260909T050000Z'],
      ['2026-09-09T05:00:00+09'],
      ['2026-09-09T05:00:00,5Z'],
      ['soon'],
      [null],
      [undefined],
      [7],
    ])('never drops a run whose time it cannot read: %j', (time) => {
      const [old, newer] = ['2025-01-01T00:00:00Z', '2025-01-02T00:00:00Z'];
      expect(kept(1, time, old, newer)).toEqual(['r0', 'r2']);
      expect(kept(1, time, time, old)).toEqual(['r0', 'r1', 'r2']);
    });

    it('counts them apart from the runs it ranked', () => {
      const path = writeHistory([
        { run_id: 'a', timestamp: 'soon' },
        { run_id: 'b', timestamp: '2026-09-01T00:00:00Z' },
        { run_id: 'c', timestamp: '2026-09-02T00:00:00Z' },
      ]);
      expect(trimStoreToNewest(path, 1)).toEqual({
        before: 3,
        after: 2,
        removed: 1,
        undated: 1,
      });
    });
  });

  describe('replaces the store in one step', () => {
    afterEach(() => {
      fsFail.rename = false;
    });

    it('leaves the old store whole, and no temp files, when it cannot', () => {
      const path = writeHistory(runsAt(3));
      const before = readFileSync(path, 'utf-8');
      fsFail.rename = true;
      expect(() => trimStoreToNewest(path, 1)).toThrow('disk full');
      expect(readFileSync(path, 'utf-8')).toBe(before);
      expect(readdirSync(dir)).toEqual(['history-v2.jsonl']);
    });

    it('leaves no temp files behind, and keeps the mode', () => {
      const path = writeHistory(runsAt(3));
      chmodSync(path, 0o640);
      trimStoreToNewest(path, 1);
      expect(readdirSync(dir)).toEqual(['history-v2.jsonl']);
      if (process.platform !== 'win32')
        expect(statSync(path).mode & 0o777).toBe(0o640);
    });

    it.skipIf(process.platform === 'win32')(
      'writes through a symlinked store, as it always did',
      () => {
        const path = writeHistory(runsAt(3));
        const link = join(dir, 'link.jsonl');
        symlinkSync(path, link);
        expect(trimStoreToNewest(link, 1).removed).toBe(2);
        expect(lstatSync(link).isSymbolicLink()).toBe(true);
        expect(new NdjsonHistoryStore(path).countRuns()).toBe(1);
      },
    );
  });
});
