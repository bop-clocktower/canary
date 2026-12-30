/**
 * `canary permission-matrix` refuses an endpoint key with an invisible
 * character (#2069). The key becomes a test title and a URL in the generated
 * suite, where a bidi override or a zero-width space makes the source read as
 * something other than what runs (Trojan Source, CVE-2021-42574).
 */

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

/** `key` is written as YAML double-quoted text, so `\\u202E` is an escape. */
const run = (key: string, extra: string[] = []) =>
  runModel(
    `roles: [admin]\ntenants: [a]\nendpoints:\n  "${key}": {admin: allow}\n`,
    extra,
  );

async function runModel(body: string, extra: string[] = []) {
  const home = mkTmp();
  try {
    const model = join(home, 'model.yaml');
    const out = join(home, 'authz.spec.ts');
    writeFileSync(model, body, 'utf-8');
    const argv = ['permission-matrix', model, '--out', out, ...extra];
    return { ...(await invokeCanary(argv)), wrote: existsSync(out) };
  } finally {
    rmTmp(home);
  }
}

const REFUSED: [string, string, string][] = [
  ['ESC', 'GET /x\\e[31m', 'U+001B'],
  ['NUL', 'GET /x\\0', 'U+0000'],
  ['DEL', 'GET /x\\x7F', 'U+007F'],
  ['a C1 control', 'GET /x\\x9B31m', 'U+009B'],
  ['a bidi override', 'GET /\\u202Enimda', 'U+202E'],
  ['a zero-width space', 'GET /ad\\u200Bmin', 'U+200B'],
  ['a tag character', 'GET /x\\U000E0041', 'U+E0041'],
  ['U+180E', 'GET /x\\u180E', 'U+180E'],
  ['a newline before the path', 'GET\\n/x', 'U+000A'],
  ['a line separator before the path', 'GET\\u2028/x', 'U+2028'],
  ['a byte order mark before the path', 'GET \\uFEFF/x', 'U+FEFF'],
];

describe('permission-matrix: invisible characters in an endpoint (#2069)', () => {
  it.each(REFUSED)('exits 2 on %s, and names it', async (_n, key, point) => {
    const res = await run(key);
    expect(res.code).toBe(2);
    expect(res.wrote).toBe(false);
    expect(res.stdout).toBe('');
    expect(res.stderr).toMatch(/^invalid model file .*: endpoint "GET/);
    expect(res.stderr).toContain(`has an invisible character (${point})`);
    expect(res.stderr.trimEnd()).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u180e]/u);
  });

  it('names each character once', async () => {
    const res = await run('GET /\\u200Ba\\u202Eb\\u200B');
    expect(res.stderr).toContain('(U+200B, U+202E)');
  });

  it('exits 2 under --json too, with the outcome', async () => {
    const res = await run('GET /ad\\u200Bmin', ['--json']);
    expect(res.code).toBe(2);
    const body = JSON.parse(res.stdout);
    expect(body.outcome).toBe('usage-error');
    expect(body.message).toContain('U+200B');
  });

  it.each([
    ['a plain key', 'GET /items/{id}'],
    ['a percent-encoded one', 'GET /ad%E2%80%8Bmin'],
    ['letters outside ASCII', 'GET /caf\u00e9/\u6771\u4eac'],
    ['a tab before the path', 'GET\\t/x'],
  ])('control: %s still writes the suite', async (_n, key) => {
    const res = await run(key);
    expect(res.stderr).toBe('');
    expect(res.code).toBe(0);
    expect(res.wrote).toBe(true);
  });
});

describe('permission-matrix: invisible characters in a name (#2069)', () => {
  /** A model whose second role or tenant is `name`, fully declared. */
  const model = (list: string, name: string) =>
    `roles: [admin${list === 'role' ? `, "${name}"` : ''}]\n` +
    `tenants: [a${list === 'tenant' ? `, "${name}"` : ''}]\n` +
    'endpoints:\n  GET /x: {admin: allow' +
    `${list === 'role' ? `, "${name}": deny` : ''}}\n`;

  const NAMES: [string, string, string][] = [
    ['ESC', 'x\\e[31m', 'U+001B'],
    ['a C1 control', 'x\\x9B31m', 'U+009B'],
    ['a bidi override', '\\u202Enimda', 'U+202E'],
    ['a zero-width space', 'ad\\u200Bmin', 'U+200B'],
    ['a line separator', 'x\\u2028y', 'U+2028'],
  ];

  describe.each(['role', 'tenant'])('a %s', (list) => {
    it.each(NAMES)('exits 2 on %s, and names it', async (_n, name, point) => {
      const res = await runModel(model(list, name));
      expect(res.code).toBe(2);
      expect(res.wrote).toBe(false);
      expect(res.stderr).toContain(`: ${list} "`);
      expect(res.stderr).toContain(
        `has an invisible character (${point}); remove it`,
      );
      expect(res.stderr).not.toContain('percent-encode');
      expect(res.stderr.trimEnd()).not.toMatch(/[\p{Cc}\p{Cf}\u2028]/u);
    });

    it.each(['QA lead', 'caf\u00e9', '\u6771\u4eac', 'a-b_c.d'])(
      'control: %s still writes the suite',
      async (name) => {
        const res = await runModel(model(list, name));
        expect(res.stderr).toBe('');
        expect(res.code).toBe(0);
        expect(res.wrote).toBe(true);
      },
    );
  });
});
