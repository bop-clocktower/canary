/**
 * `canary permission-matrix` on a model it cannot use (#2054).
 *
 * Exit 1 is a real finding (ADR 0009), so an invalid model must not crash
 * into it. A model that fails validation, a file it cannot read and YAML that
 * does not parse are usage: exit 2, one stderr line, no stack, no suite
 * written, and no bytes of a malformed file echoed back (ADR 0051). The
 * zero-cell and undeclared-cell abstentions keep exit 3.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { parseMatrix } from '../src/core/permission-matrix.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const EXIT_USAGE = 2;

const ONE_CELL =
  'roles: [admin]\ntenants: [a]\nendpoints:\n  GET /x:\n    admin: allow\n';

/**
 * Writes `body` as the model (nothing for `null`, a directory for `'DIR'`)
 * and runs the command with `--out`, plus `extra`.
 */
async function run(body: string | null, extra: string[] = []) {
  const home = mkTmp();
  try {
    const model = join(home, 'model.yaml');
    const out = join(home, 'authz.spec.ts');
    if (body === 'DIR') mkdirSync(model);
    else if (body !== null) writeFileSync(model, body, 'utf-8');
    const res = await invokeCanary([
      'permission-matrix',
      model,
      '--out',
      out,
      ...extra,
    ]);
    return { ...res, wrote: existsSync(out) };
  } finally {
    rmTmp(home);
  }
}

/** The ADR 0009 usage contract every case below shares. */
function expectUsage(res: Awaited<ReturnType<typeof run>>, msg: RegExp) {
  expect(res.code).toBe(EXIT_USAGE);
  expect(res.stderr).toMatch(msg);
  expect(res.stderr).not.toMatch(/\n\s+at /);
  expect(res.stderr.trim().split('\n')).toHaveLength(1);
  expect(res.wrote).toBe(false);
}

const INVALID: [string, string, RegExp][] = [
  [
    'an empty roles list',
    'roles: []\ntenants: [a]\nendpoints: {}\n',
    /invalid model .*non-empty "roles" list/,
  ],
  [
    'a missing tenants list',
    'roles: [admin]\nendpoints: {}\n',
    /invalid model .*non-empty "tenants" list/,
  ],
  [
    'missing endpoints',
    'roles: [admin]\ntenants: [a]\n',
    /invalid model .*"endpoints" map/,
  ],
  [
    'endpoints as a list',
    'roles: [admin]\ntenants: [a]\nendpoints: [GET /x]\n',
    /invalid model .*"endpoints" map/,
  ],
  [
    'an endpoint key that is not METHOD /path',
    `${ONE_CELL}  items:\n    admin: allow\n`,
    /invalid model .*endpoint "items" must be written as "METHOD \/path"/,
  ],
  [
    'existence_probes that is not a list',
    `${ONE_CELL}existence_probes: GET /x\n`,
    /invalid model .*"existence_probes" must be a list/,
  ],
  [
    'an existence probe on an undeclared endpoint',
    `${ONE_CELL}existence_probes: [GET /nope]\n`,
    /invalid model .*existence probe "GET \/nope" is not in endpoints/,
  ],
  [
    'a YAML document that is not a mapping',
    '- roles\n- tenants\n',
    /invalid model .*"roles"/,
  ],
];

describe('canary permission-matrix: an invalid model exits 2 (#2054)', () => {
  for (const mode of [[], ['--json']]) {
    const label = mode.length ? '--json' : '--out';
    it.each(INVALID)(`${label}: exits 2 on %s`, async (_n, body, msg) => {
      expectUsage(await run(body, mode), msg);
    });

    it(`${label}: exits 2 on a missing file, naming the errno`, async () => {
      const res = await run(null, mode);
      expectUsage(res, /cannot read the model file .*model\.yaml: ENOENT/);
    });

    it(`${label}: exits 2 when the model path is a directory`, async () => {
      expectUsage(
        await run('DIR', mode),
        /cannot read the model file .*EISDIR/,
      );
    });

    it(`${label}: exits 2 on YAML that does not parse`, async () => {
      const res = await run('roles: [SECRET-BYTES\n b: : :\n', mode);
      expectUsage(res, /unreadable model file .*not valid YAML.*line 2/);
      // js-yaml's own message quotes the source; none of it may reach stderr.
      expect(res.stderr).not.toContain('SECRET');
    });
  }

  it('--json: names the usage outcome on stdout', async () => {
    const res = await run('roles: []\ntenants: [a]\nendpoints: {}\n', [
      '--json',
    ]);
    const body = JSON.parse(res.stdout);
    expect(body.outcome).toBe('usage-error');
    expect(body.exitCode).toBe(EXIT_USAGE);
    expect(body.message).toMatch(/non-empty "roles" list/);
  });

  it('--out: prints nothing on stdout', async () => {
    const res = await run('roles: []\ntenants: [a]\nendpoints: {}\n');
    expect(res.stdout).toBe('');
  });

  it('shows a control character from the model as inert text', async () => {
    const body = `${ONE_CELL}  "BAD\\u001b[31m\\nNEXT":\n    admin: allow\n`;
    const res = await run(body);
    expectUsage(res, /endpoint "BAD.*must be written as "METHOD \/path"/);
    expect(res.stderr).not.toContain('\u001b');
  });

  it('shows a control character in the path as inert text', async () => {
    const res = await invokeCanary(['permission-matrix', 'no\u001b[31m.yaml']);
    expect(res.code).toBe(EXIT_USAGE);
    expect(res.stderr).toMatch(/cannot read the model file .*: ENOENT/);
    expect(res.stderr).not.toContain('\u001b');
  });
});

describe('permission-matrix exit-code controls (#2054)', () => {
  it('a valid model still exits 0 and writes the suite', async () => {
    const res = await run(ONE_CELL);
    expect(res.code).toBe(0);
    expect(res.stderr).toBe('');
    expect(res.wrote).toBe(true);
  });

  it('a zero-cell model still abstains with exit 3', async () => {
    const res = await run('roles: [admin]\ntenants: [a]\nendpoints: {}\n');
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.wrote).toBe(false);
  });

  it('an undeclared cell still exits 3', async () => {
    const res = await run(ONE_CELL.replace('admin: allow', 'other: allow'));
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.wrote).toBe(true);
  });
});

describe('parseMatrix marks its own validation errors (#2054)', () => {
  it.each(INVALID)('%s throws a PermissionMatrixModelError', (_n, body) => {
    expect(() => parseMatrix(body)).toThrow(
      expect.objectContaining({ name: 'PermissionMatrixModelError' }),
    );
  });

  it('a YAML syntax error keeps the parser own error name', () => {
    expect(() => parseMatrix('roles: [x\n b: : :\n')).toThrow(
      expect.objectContaining({ name: 'YAMLException' }),
    );
  });
});
