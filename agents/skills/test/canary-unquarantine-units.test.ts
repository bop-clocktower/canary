// #1323: a ledger row with `unit` quarantines a parked Postman collection or
// Maestro flow, not a marker in a test file. The audit used to look for its
// marker, find none, class it `stale` and exit 1 under --strict. It now gets
// its own class: listed, never stale, actionable only once past `expiry`.
// `trial` and `verdict` refuse it: trying a unit would mean running Newman or
// Maestro, and it is lifted by moving it out of the quarantine folder.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { audit } from '../claude-code/canary-unquarantine/scripts/audit.mjs';
import { main } from '../claude-code/canary-unquarantine/scripts/cli.mjs';
import { planVerdict } from '../claude-code/canary-unquarantine/scripts/verdict.mjs';
import { plainLine } from '../claude-code/canary-unquarantine/scripts/report.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const FILE = 'api/deferred/checkout.postman_collection.json';
const LIFT_BY_MOVING = /move it out of the quarantine folder/;

const unitRow = (expiry = '', issue = '#12') => ({
  test: 'Checkout API',
  file: FILE,
  kind: 'skipped',
  marker: 'deferred/',
  unit: 'collection',
  commit: 'abc',
  reason: 'chore: park checkout',
  cause: '',
  issue,
  expiry,
});

/** A suite whose ledger holds `entries`, and a collection parked in it. */
function suiteWith(entries: object[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unq-units-'));
  tmps.push(dir);
  fs.mkdirSync(path.join(dir, 'api', 'deferred'), { recursive: true });
  fs.writeFileSync(path.join(dir, FILE), '{"info":{"_postman_id":"x"}}');
  fs.mkdirSync(path.join(dir, '.canary'));
  fs.writeFileSync(
    path.join(dir, '.canary', 'quarantine.json'),
    JSON.stringify({ schema_version: 2, entries }),
  );
  return dir;
}

/** No tracker is ever asked about a unit row: every command fails. */
const offline = () => ({ status: 1, stdout: '', stderr: 'offline', error: '' });

function callMain(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    out.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  const code = main(argv, { run: offline, env: {} });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('audit: a unit row has its own class', () => {
  it('is listed as `unit`, never `stale`, and is not actionable before expiry', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [unitRow('2999-01-01')],
      lookup: {},
      scan: false,
    });
    expect(result.rows[0]).toMatchObject({
      class: 'unit',
      unit: 'collection',
      test: 'Checkout API',
      expired: false,
    });
    expect(result.counts.stale).toBe(0);
    expect(result.counts.unit).toBe(1);
    expect(result.verdict).toMatchObject({ status: 'clear', actionable: 0 });
  });

  it('a unit row with no expiry is never actionable', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [unitRow()],
      lookup: {},
      scan: false,
    });
    expect(result.verdict.actionable).toBe(0);
  });

  it('an expired unit row is actionable, and says how to lift it', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [unitRow('2020-01-01')],
      lookup: {},
      scan: false,
    });
    expect(result.rows[0]).toMatchObject({ class: 'unit', expired: true });
    expect(result.rows[0].why).toMatch(LIFT_BY_MOVING);
    expect(result.verdict).toMatchObject({ status: 'action', actionable: 1 });
  });

  it('`audit --strict` exits 0 for a live unit row and 1 for an expired one', () => {
    const live = suiteWith([unitRow('2999-01-01')]);
    const r = callMain(['audit', '--repo', live, '--strict', '--no-scan']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Parked units.*: 1/);
    expect(r.out).toContain('Checkout API');
    const expired = suiteWith([unitRow('2020-01-01')]);
    expect(
      callMain(['audit', '--repo', expired, '--strict', '--no-scan']).code,
    ).toBe(1);
  });

  it('a typo `unit` is an ordinary row, classed by its marker (D7)', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [{ ...unitRow('2999-01-01'), unit: 'colection' }],
      lookup: {},
      scan: false,
    });
    expect(result.rows[0].class).toBe('stale');
    expect('unit' in result.counts).toBe(false);
  });

  it('a unit row with no issue is `unlinked`, as any row is, and fails --strict (D8)', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [unitRow('2999-01-01', '')],
      lookup: {},
      scan: false,
    });
    expect(result.rows[0]).toMatchObject({
      class: 'unlinked',
      unit: 'collection',
    });
    expect(result.verdict).toMatchObject({ status: 'action', actionable: 1 });
    const dir = suiteWith([unitRow('2999-01-01', '')]);
    expect(
      callMain(['audit', '--repo', dir, '--strict', '--no-scan']).code,
    ).toBe(1);
  });

  it('a unit row whose file is gone is `stale`: it was lifted or moved', () => {
    const repo = suiteWith([]);
    fs.rmSync(path.join(repo, FILE));
    const result = audit({
      repo,
      rows: [unitRow('2999-01-01')],
      lookup: {},
      scan: false,
    });
    expect(result.rows[0]).toMatchObject({
      class: 'stale',
      unit: 'collection',
    });
    expect(result.rows[0].why).toMatch(/no longer exists/);
    expect(result.verdict.actionable).toBe(1);
  });

  it('a ledger with no unit rows reports no `unit` count at all', () => {
    const result = audit({
      repo: suiteWith([]),
      rows: [{ ...unitRow(), unit: undefined, kind: 'removed' }],
      lookup: {},
      scan: false,
    });
    expect('unit' in result.counts).toBe(false);
    expect('units_expired' in result.denominator).toBe(false);
  });
});

describe('trial and verdict refuse a unit row', () => {
  it('trial lists the unit row as refused, with the lift-by-moving message', () => {
    const dir = suiteWith([unitRow('2020-01-01')]);
    const r = callMain(['trial', '--repo', dir, '--json']);
    const plan = JSON.parse(r.out);
    expect(plan.lifts).toEqual([]);
    expect(plan.refused).toEqual([
      expect.objectContaining({ test: 'Checkout API', file: FILE }),
    ]);
    expect(plan.refused[0].why).toMatch(LIFT_BY_MOVING);
  });

  it('verdict refuses a manifest lift that is a unit row', () => {
    const trial = {
      manifest: {
        lifts: [
          {
            test: 'Checkout API',
            file: FILE,
            ledgerRows: [
              { test: 'Checkout API', file: FILE, unit: 'collection' },
            ],
          },
        ],
      },
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unq-units-res-'));
    tmps.push(dir);
    const junit =
      '<testsuite><testcase name="Checkout API" classname="x"/></testsuite>';
    fs.writeFileSync(path.join(dir, 'r.xml'), junit);
    expect(() => planVerdict(trial, dir)).toThrow(LIFT_BY_MOVING);
  });
});

describe('plainLine: text a terminal shows as written (#1549)', () => {
  it('flattens ESC, CSI, OSC 8, C1 and line breaks to spaces, keeping the words', () => {
    expect(
      plainLine(
        'a\u001b[31mred\u001b]8;;https://x.example\u001b\\link\u0007\u009bz\r\nb\u2028c',
      ),
    ).toBe('a [31mred ]8;;https://x.example \\link z b c');
  });

  it('drops invisible and reordering characters', () => {
    expect(plainLine('safe\u202Eevil\u200B\u2066x')).toBe('safeevilx');
  });

  it('leaves ordinary text, quotes and non-ASCII letters alone', () => {
    const text = 'trial manifest ledger "café/ü.json" is not the ledger';
    expect(plainLine(text)).toBe(text);
  });

  it('reads a missing message as empty', () => {
    expect(plainLine(undefined)).toBe('');
  });
});
