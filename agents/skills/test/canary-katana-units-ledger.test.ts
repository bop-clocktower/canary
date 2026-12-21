// #1323: a suite that is not a test file -- a Postman collection, a Maestro
// flow, a flow a data-driven runner reads -- is quarantined by a ledger row
// carrying `unit` (`collection` or `flow`), with the unit's name in `test`.
//
// The field is optional. A row without it must read, append and rewrite
// exactly as before: adding `unit: ''` to every row would turn the next append
// into a whole-file diff, the loss #1569 guards against.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as ledger from '../claude-code/canary-katana/scripts/ledger.mjs';

const tmps: string[] = [];
const ledgerPath = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-units-ledger-'));
  tmps.push(d);
  return path.join(d, '.canary', 'quarantine.json');
};
afterEach(() => {
  while (tmps.length)
    fs.rmSync(tmps.pop() as string, { recursive: true, force: true });
});

const unitRow = (test: string, extra: Record<string, string> = {}) => ({
  test,
  file: 'flows/runner.test.ts',
  kind: 'skipped',
  marker: 'manifest quarantine',
  commit: 'abc123',
  author: 'Ada Lovelace',
  date: '2026-12-01T10:00:00+00:00',
  reason: 'chore: park the login flow',
  unit: 'flow',
  ...extra,
});

describe('ledger: the optional `unit` field (#1323)', () => {
  it('exports the two unit kinds', () => {
    expect(ledger.UNITS).toEqual(['collection', 'flow']);
  });

  // D7: only the two kinds are units; a typo is an ordinary row everywhere.
  it('isUnit accepts only collection and flow', () => {
    expect(ledger.isUnit({ unit: 'collection' })).toBe(true);
    expect(ledger.isUnit({ unit: 'flow' })).toBe(true);
    for (const unit of ['colection', '', 'Flow', undefined, 7])
      expect(ledger.isUnit({ unit })).toBe(false);
  });

  it('a typo `unit` read from disk is kept as written, and is not a unit', () => {
    const p = ledgerPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(
      p,
      JSON.stringify({
        schema_version: 2,
        entries: [unitRow('a', { unit: 'colection' })],
      }),
    );
    const [row] = ledger.load(p).entries;
    expect(row.unit).toBe('colection');
    expect(ledger.isUnit(row)).toBe(false);
  });

  it('a row with `unit` keeps it through append, load and a second append', () => {
    const p = ledgerPath();
    ledger.appendEntries(p, [unitRow('login')]);
    expect(ledger.load(p).entries[0].unit).toBe('flow');
    ledger.appendEntries(p, [unitRow('checkout')]);
    const rows = ledger.load(p).entries;
    expect(rows.map((r: { unit?: string }) => r.unit)).toEqual([
      'flow',
      'flow',
    ]);
    expect(JSON.parse(fs.readFileSync(p, 'utf8')).entries[0].unit).toBe('flow');
  });

  it('two units in one file stay apart', () => {
    const p = ledgerPath();
    ledger.appendEntries(p, [unitRow('login'), unitRow('checkout')]);
    const tests = ledger.load(p).entries.map((r: { test: string }) => r.test);
    expect(tests.sort()).toEqual(['checkout', 'login']);
  });

  it('a re-run of the same unit row adds nothing', () => {
    const p = ledgerPath();
    ledger.appendEntries(p, [unitRow('login')]);
    ledger.appendEntries(p, [unitRow('login')]);
    expect(ledger.load(p).entries).toHaveLength(1);
  });

  it('a caused unit row supersedes a causeless one for the same unit', () => {
    const p = ledgerPath();
    ledger.appendEntries(p, [unitRow('login')]);
    ledger.appendEntries(p, [
      unitRow('login', { cause: 'product-defect', issue: '#9' }),
    ]);
    const rows = ledger.load(p).entries;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ unit: 'flow', cause: 'product-defect' });
  });

  it('a row without `unit` is built, written and read with no `unit` key', () => {
    expect('unit' in ledger.LedgerEntry({ test: 't', file: 'f' })).toBe(false);
    const p = ledgerPath();
    const { unit: _drop, ...plain } = unitRow('test_a');
    ledger.appendEntries(p, [plain]);
    expect(fs.readFileSync(p, 'utf8')).not.toContain('"unit"');
    expect('unit' in ledger.load(p).entries[0]).toBe(false);
  });
});
