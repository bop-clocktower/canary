// #1323: `canary-katana --check` holds a parked Postman collection or Maestro
// flow to a ledger row, exactly as it holds a static `it.skip`: an unledgered
// unit fails (exit 1) naming its file and name, `--record` writes the row, and
// the units read count toward the denominator, so a repo whose only quarantine
// is a parked collection is checked, not abstained.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { main } from '../claude-code/canary-katana/scripts/cli.mjs';

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

function repoWith(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-units-check-'));
  tmps.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const ledgerFile = (dir: string) =>
  path.join(dir, '.canary', 'quarantine.json');

function writeLedger(dir: string, entries: object[]) {
  fs.mkdirSync(path.join(dir, '.canary'), { recursive: true });
  fs.writeFileSync(
    ledgerFile(dir),
    JSON.stringify({ schema_version: 2, entries }, null, 2),
  );
}

function run(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    out.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation((s?: unknown) => {
    err.push(String(s));
  });
  const code = main(argv);
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const checkJson = (dir: string, extra: string[] = []) => {
  const r = run(['--check', '--repo', dir, '--json', ...extra]);
  return { code: r.code, doc: JSON.parse(r.out) };
};

const POSTMAN = JSON.stringify({
  info: {
    _postman_id: '1b2c',
    name: 'Checkout API',
    schema:
      'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
});
const MAESTRO = 'appId: com.example.shop\nname: Login flow\n---\n- launchApp\n';
const CLEAN_TEST = "import { it } from 'vitest';\nit('works', () => {});\n";

const COLLECTION = 'api/deferred/checkout.postman_collection.json';
const FLOW = 'mobile/pending/login.yaml';

const unitRow = (file: string, test: string, unit: string) => ({
  test,
  file,
  kind: 'skipped',
  marker: 'deferred/',
  unit,
});

describe('katana --check: parked units need a ledger row', () => {
  it('an unledgered collection and flow exit 1, each named by file and unit', () => {
    const dir = repoWith({ [COLLECTION]: POSTMAN, [FLOW]: MAESTRO });
    const r = run(['--check', '--repo', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain(COLLECTION);
    expect(r.out).toContain('"Checkout API"');
    expect(r.out).toContain(FLOW);
    expect(r.out).toContain('"Login flow"');
    expect(r.out).toMatch(/collection .*has no ledger row/);
  });

  it('passes once each unit has its row', () => {
    const dir = repoWith({ [COLLECTION]: POSTMAN, [FLOW]: MAESTRO });
    writeLedger(dir, [
      unitRow(COLLECTION, 'Checkout API', 'collection'),
      unitRow(FLOW, 'Login flow', 'flow'),
    ]);
    const { code, doc } = checkJson(dir);
    expect(code).toBe(0);
    expect(doc.units).toBe(2);
    expect(doc.unledgered).toEqual([]);
  });

  it('the units read count toward the denominator: a units-only repo is checked, not abstained', () => {
    const dir = repoWith({ [COLLECTION]: POSTMAN });
    const { code, doc } = checkJson(dir);
    expect(code).toBe(1);
    expect(doc.abstained).toBe(false);
    expect(doc.checked).toBe(1);
    expect(doc.units).toBe(1);
    expect(doc.unledgered[0]).toMatchObject({
      file: COLLECTION,
      test: 'Checkout API',
      unit: 'collection',
      marker: 'deferred/',
    });
  });

  it('ignores the same file outside a quarantine folder, and non-unit JSON/YAML inside one', () => {
    const dir = repoWith({
      'tests/a.test.ts': CLEAN_TEST,
      'api/checkout.postman_collection.json': POSTMAN,
      'test/fixtures/pending/order.json': '{"id": 1}',
      'test/fixtures/pending/config.yml': 'name: fixture\n',
    });
    const { code, doc } = checkJson(dir);
    expect(code).toBe(0);
    expect(doc.units).toBe(0);
    expect(doc.checked).toBe(1);
  });

  it('a PATH that selects only a parked unit is not unmatched', () => {
    const dir = repoWith({
      [COLLECTION]: POSTMAN,
      'tests/a.test.ts': CLEAN_TEST,
    });
    const { doc } = checkJson(dir, ['api/deferred']);
    expect(doc.unmatched).toEqual([]);
    expect(doc.units).toBe(1);
    expect(doc.checked).toBe(1);
  });

  it('a repo with no test file and no unit still abstains (exit 3)', () => {
    const dir = repoWith({ 'README.md': '# hi\n' });
    expect(run(['--check', '--repo', dir]).code).toBe(3);
  });

  it('names a candidate skipped for size in a note and in --json', () => {
    const big = `{"pad":"${'x'.repeat(5 * 1024 * 1024 + 1)}"}`;
    const dir = repoWith({
      'tests/a.test.ts': CLEAN_TEST,
      'api/deferred/huge.json': big,
    });
    const r = run(['--check', '--repo', dir]);
    expect(r.out).toContain(
      'note: 1 file(s) in a quarantine folder skipped unread (over 5 MB): api/deferred/huge.json',
    );
    expect(checkJson(dir).doc.oversize).toEqual(['api/deferred/huge.json']);
  });

  it('prints the parked-unit phrase only when units were read', () => {
    const dir = repoWith({ [COLLECTION]: POSTMAN });
    expect(run(['--check', '--repo', dir]).out).toContain(
      'in 0 test file(s), 1 parked unit(s) under deferred/, pending/;',
    );
  });
});

describe('katana --check --record: a unit row', () => {
  it('writes unit, test, file, kind "skipped" and a marker naming the folder', () => {
    const dir = repoWith({ [COLLECTION]: POSTMAN, [FLOW]: MAESTRO });
    expect(run(['--check', '--record', '--repo', dir]).code).toBe(0);
    const entries = JSON.parse(
      fs.readFileSync(ledgerFile(dir), 'utf8'),
    ).entries;
    expect(entries).toEqual([
      expect.objectContaining({
        unit: 'collection',
        test: 'Checkout API',
        file: COLLECTION,
        kind: 'skipped',
        marker: 'deferred/',
        cause: '',
      }),
      expect.objectContaining({
        unit: 'flow',
        test: 'Login flow',
        file: FLOW,
        kind: 'skipped',
        marker: 'pending/',
      }),
    ]);
    expect(run(['--check', '--repo', dir]).code).toBe(0);
  });

  it('takes provenance from the commit that moved the unit into the folder', () => {
    const dir = repoWith({ 'api/checkout.postman_collection.json': POSTMAN });
    const git = (...a: string[]) =>
      spawnSync(
        'git',
        ['-c', 'user.name=Ada', '-c', 'user.email=a@example.com', ...a],
        { cwd: dir, encoding: 'utf8' },
      );
    git('init', '-q');
    git('add', '.');
    git('commit', '-q', '-m', 'feat: checkout collection');
    fs.mkdirSync(path.join(dir, 'api', 'deferred'));
    git('mv', 'api/checkout.postman_collection.json', COLLECTION);
    git('commit', '-q', '-m', 'chore: park checkout\n\nTicket: API-7');
    expect(run(['--check', '--record', '--repo', dir]).code).toBe(0);
    const [entry] = JSON.parse(
      fs.readFileSync(ledgerFile(dir), 'utf8'),
    ).entries;
    expect(entry.reason).toBe('chore: park checkout');
    expect(entry.issue).toBe('API-7');
    expect(entry.author).toBe('Ada');
  });
});

describe('katana --check --record in a shallow clone', () => {
  it('writes empty provenance for a shallow boundary commit, and says why', () => {
    const src = repoWith({ 'api/checkout.postman_collection.json': POSTMAN });
    const git = (cwd: string, ...a: string[]) =>
      spawnSync(
        'git',
        ['-c', 'user.name=Ada', '-c', 'user.email=a@example.com', ...a],
        { cwd, encoding: 'utf8' },
      );
    git(src, 'init', '-q');
    git(src, 'add', '.');
    git(src, 'commit', '-q', '-m', 'feat: checkout collection');
    fs.mkdirSync(path.join(src, 'api', 'deferred'));
    git(src, 'mv', 'api/checkout.postman_collection.json', COLLECTION);
    git(src, 'commit', '-q', '-m', 'chore: park checkout');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-shallow-'));
    tmps.push(root);
    const clone = path.join(root, 'clone');
    const c = git(root, 'clone', '-q', '--depth', '1', `file://${src}`, clone);
    expect(c.status).toBe(0);
    const r = run(['--check', '--record', '--repo', clone]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      'note: 1 row(s) recorded without provenance: their commit is the boundary of a shallow clone',
    );
    const [entry] = JSON.parse(
      fs.readFileSync(ledgerFile(clone), 'utf8'),
    ).entries;
    expect(entry).toMatchObject({ commit: '', author: '', date: '' });
  });
});

describe('katana --check --quarantine-dirs: the folders can be changed', () => {
  it('reads the named folders instead of deferred/ and pending/', () => {
    const dir = repoWith({
      'api/parked/checkout.json': POSTMAN,
      [COLLECTION]: POSTMAN,
    });
    const { code, doc } = checkJson(dir, [
      '--quarantine-dirs',
      'parked,on-hold',
    ]);
    expect(code).toBe(1);
    expect(doc.units).toBe(1);
    expect(doc.unledgered[0].file).toBe('api/parked/checkout.json');
    expect(doc.unledgered[0].fix).toContain('--quarantine-dirs parked,on-hold');
  });

  it('a folder name with a slash, or an empty list, is a usage error', () => {
    const dir = repoWith({ 'tests/a.test.ts': CLEAN_TEST });
    expect(
      run(['--check', '--repo', dir, '--quarantine-dirs', 'a/b']).code,
    ).toBe(2);
    expect(run(['--check', '--repo', dir, '--quarantine-dirs', ',']).code).toBe(
      2,
    );
  });

  it('is refused outside --check', () => {
    const dir = repoWith({ 'tests/a.test.ts': CLEAN_TEST });
    const r = run(['--repo', dir, '--quarantine-dirs', 'parked']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--quarantine-dirs requires --check');
  });
});
