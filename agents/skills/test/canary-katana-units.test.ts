// #1323: suites that are not test files. A consumer quarantines a Postman
// collection or a Maestro flow by moving it into a `deferred/` or `pending/`
// folder, where the runner never sees it -- so the skip was invisible to every
// report. katana now finds such a unit by its folder AND its content: a folder
// name alone would sweep up fixture directories that happen to be called
// `pending/`.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_QUARANTINE_DIRS,
  scanUnits,
  unitOf,
} from '../claude-code/canary-katana/scripts/units.mjs';

const tmps: string[] = [];
afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

function repoWith(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-units-'));
  tmps.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const POSTMAN = JSON.stringify({
  info: {
    _postman_id: '1b2c',
    name: 'Checkout API',
    schema:
      'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  item: [],
});

const MAESTRO = [
  'appId: com.example.shop',
  'name: "Login flow" # the config section',
  '---',
  '- launchApp',
  '- tapOn: "Sign in"',
  '',
].join('\n');

describe('unitOf: what a unit is', () => {
  it('a Postman collection by its schema URL, named by info.name', () => {
    const doc = { info: { name: 'Cart', schema: 'https://getpostman.com/x' } };
    expect(unitOf('a/cart.json', JSON.stringify(doc))).toEqual({
      unit: 'collection',
      name: 'Cart',
    });
  });

  it('a Postman collection by info._postman_id alone', () => {
    const doc = { info: { _postman_id: 'x', name: 'Orders' } };
    expect(unitOf('a/orders.json', JSON.stringify(doc))?.unit).toBe(
      'collection',
    );
  });

  it('a Maestro flow by its top-level appId, named by the config `name`', () => {
    expect(unitOf('f/login.yaml', MAESTRO)).toEqual({
      unit: 'flow',
      name: 'Login flow',
    });
  });

  it('a Maestro flow with only a config section and no name takes the file name', () => {
    expect(unitOf('f/smoke.yml', 'appId: com.x\n')).toEqual({
      unit: 'flow',
      name: 'smoke',
    });
  });

  it('an appId below the first document is not a Maestro config', () => {
    expect(unitOf('f/x.yaml', 'name: a\n---\nappId: com.x\n')).toBeNull();
  });

  it('an indented appId is not top-level', () => {
    expect(unitOf('f/x.yaml', 'env:\n  appId: com.x\n')).toBeNull();
  });

  it('a collection without info.name is named for its file', () => {
    const doc = { info: { _postman_id: 'x' } };
    expect(
      unitOf('a/checkout.postman_collection.json', JSON.stringify(doc))?.name,
    ).toBe('checkout');
  });

  it('JSON that is not a collection, or is not JSON, is not a unit', () => {
    expect(unitOf('a/x.json', '{"info":{"name":"pkg"}}')).toBeNull();
    expect(
      unitOf('a/x.json', '{"info":{"schema":"https://json-schema.org"}}'),
    ).toBeNull();
    expect(unitOf('a/x.json', '[1,2]')).toBeNull();
    expect(unitOf('a/x.json', '{not json')).toBeNull();
    expect(unitOf('a/x.md', MAESTRO)).toBeNull();
  });
});

describe('scanUnits: where a unit is quarantined', () => {
  it('the default folders are deferred and pending', () => {
    expect(DEFAULT_QUARANTINE_DIRS).toEqual(['deferred', 'pending']);
  });

  it('finds a collection and a flow under a quarantine folder, at any depth', () => {
    const repo = repoWith({
      'api/deferred/checkout.postman_collection.json': POSTMAN,
      'mobile/flows/pending/login.yaml': MAESTRO,
    });
    const scan = scanUnits(repo);
    expect(scan.units).toEqual([
      {
        file: 'api/deferred/checkout.postman_collection.json',
        test: 'Checkout API',
        unit: 'collection',
        marker: 'deferred/',
      },
      {
        file: 'mobile/flows/pending/login.yaml',
        test: 'Login flow',
        unit: 'flow',
        marker: 'pending/',
      },
    ]);
  });

  it('ignores the same file outside a quarantine folder', () => {
    const repo = repoWith({
      'api/checkout.postman_collection.json': POSTMAN,
      'mobile/login.yaml': MAESTRO,
      'api/deferred-ish/x.json': POSTMAN,
    });
    expect(scanUnits(repo).units).toEqual([]);
  });

  it('ignores a non-unit JSON or YAML inside one (a fixture folder)', () => {
    const repo = repoWith({
      'test/fixtures/pending/order.json': '{"id": 1, "info": {"name": "x"}}',
      'test/fixtures/pending/config.yaml': 'name: fixture\n',
    });
    expect(scanUnits(repo).units).toEqual([]);
  });

  it('never walks node_modules or .git', () => {
    const repo = repoWith({
      'node_modules/pkg/deferred/c.json': POSTMAN,
      '.git/deferred/c.json': POSTMAN,
    });
    expect(scanUnits(repo).units).toEqual([]);
  });

  it('takes other folder names when given them', () => {
    const repo = repoWith({
      'api/parked/checkout.json': POSTMAN,
      'api/deferred/other.json': POSTMAN,
    });
    const scan = scanUnits(repo, ['parked']);
    expect(scan.units.map((u: { file: string }) => u.file)).toEqual([
      'api/parked/checkout.json',
    ]);
    expect(scan.units[0].marker).toBe('parked/');
  });

  it('matches folder names whatever their case, and keeps the real case in the marker', () => {
    const repo = repoWith({ 'api/Deferred/checkout.json': POSTMAN });
    const scan = scanUnits(repo);
    expect(scan.units.map((u: { marker: string }) => u.marker)).toEqual([
      'Deferred/',
    ]);
  });

  it('skips a candidate over 5 MB without parsing it, and counts it', () => {
    const big = `{"info":{"_postman_id":"x"},"pad":"${'x'.repeat(5 * 1024 * 1024)}"}`;
    const repo = repoWith({ 'api/deferred/big.json': big });
    const scan = scanUnits(repo);
    expect(scan.units).toEqual([]);
    expect(scan.oversize).toEqual(['api/deferred/big.json']);
  });
});

describe('unitOf: the Postman schema is matched by host, not substring', () => {
  const withSchema = (schema: string, extra = {}) =>
    JSON.stringify({ info: { name: 'C', schema, ...extra } });

  it('accepts the real schema URL', () => {
    const real =
      'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
    expect(unitOf('a/c.json', withSchema(real))?.unit).toBe('collection');
  });

  it.each([
    'https://evil.example/?getpostman.com',
    'https://getpostman.com.evil.example/',
    'ftp://schema.getpostman.com/x',
    'getpostman.com is not a URL',
  ])('rejects %s without _postman_id', (schema) => {
    expect(unitOf('a/c.json', withSchema(schema))).toBeNull();
  });

  it('still accepts any schema when _postman_id is present', () => {
    const doc = withSchema('https://evil.example/?getpostman.com', {
      _postman_id: 'x',
    });
    expect(unitOf('a/c.json', doc)?.unit).toBe('collection');
  });
});

describe('unitOf: review fixes', () => {
  const BOM = '\u{FEFF}';

  it('a BOM-prefixed Postman collection is still a collection', () => {
    expect(unitOf('a/c.json', BOM + POSTMAN)).toEqual({
      unit: 'collection',
      name: 'Checkout API',
    });
  });

  it('a BOM-prefixed Maestro flow is still a flow', () => {
    expect(unitOf('f/login.yaml', BOM + MAESTRO)).toEqual({
      unit: 'flow',
      name: 'Login flow',
    });
  });

  it('a quoted name keeps a # inside its quotes', () => {
    expect(unitOf('f/x.yaml', 'appId: a\nname: "Login #2"\n')?.name).toBe(
      'Login #2',
    );
    expect(unitOf('f/x.yaml', "appId: a\nname: 'Cart #3' # note\n")?.name).toBe(
      'Cart #3',
    );
  });

  it('an unquoted name drops a trailing # comment', () => {
    expect(unitOf('f/x.yaml', 'appId: a\nname: Login # the flow\n')?.name).toBe(
      'Login',
    );
  });
});
