/**
 * `canary permission-matrix` (#857): writes the suite, and a matrix with holes
 * exits 3 rather than reading as a clean generation.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const MODEL = `roles: [staff]
tenants: [a, b]
endpoints:
  GET /persons/{id}:
    staff: own-tenant
`;

/** A well-formed model whose grid has zero cells (#1937). */
const EMPTY = 'roles: [admin]\ntenants: [a]\nendpoints: {}\n';

/** The smallest non-empty grid: 1 role x 1 tenant x 1 endpoint = 1 cell. */
const ONE_CELL =
  'roles: [admin]\ntenants: [a]\nendpoints:\n  GET /x:\n    admin: allow\n';

async function run(model: string, extra: string[] = []) {
  const home = mkTmp();
  try {
    const m = join(home, 'model.yaml');
    const out = join(home, 'authz.spec.ts');
    writeFileSync(m, model, 'utf-8');
    const res = await invokeCanary([
      'permission-matrix',
      m,
      '--out',
      out,
      ...extra,
    ]);
    return {
      ...res,
      spec: existsSync(out) ? readFileSync(out, 'utf-8') : null,
    };
  } finally {
    rmTmp(home);
  }
}

describe('canary permission-matrix', () => {
  it('writes one test per cell and exits 0 when fully declared', async () => {
    const res = await run(MODEL);
    expect(res.code).toBe(0);
    expect(res.stdout).toMatch(/Wrote 4 cell test\(s\).*2 cross-tenant/);
    expect(res.spec).toContain('staff@a -> b: GET /persons/{id} is denied');
  });

  it('counts existence probes in the summary', async () => {
    const res = await run(`${MODEL}existence_probes:\n  - GET /persons/{id}\n`);
    expect(res.code).toBe(0);
    // staff is own-tenant over 2 tenants: 2 denied cross-tenant cells.
    expect(res.stdout).toMatch(/\+ 2 existence probe\(s\)/);
    expect(res.spec).toContain('existence is not revealed');
  });

  it('still writes the suite but exits 3 when a cell is undeclared', async () => {
    const res = await run(MODEL.replace('staff:', 'other:'));
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.stdout).toMatch(/UNDECLARED/);
    expect(res.stdout).toContain('GET /persons/{id} × staff');
    expect(res.spec).toContain('test.fixme(');
  });

  it('exits 3 as JSON too when a cell is undeclared', async () => {
    const res = await run(MODEL.replace('staff:', 'other:'), ['--json']);
    expect(res.code).toBe(EXIT_ABSTAINED);
    const body = JSON.parse(res.stdout);
    expect(body.undeclared).toEqual(['GET /persons/{id} × staff']);
    // The flag tracks the exit code: 3 is "abstained" CLI-wide (ADR 0009).
    expect(body.checked).toBe(4);
    expect(body.abstained).toBe(true);
  });
});

describe('canary permission-matrix on a zero-cell model (#1937)', () => {
  it('abstains with exit 3 and writes no suite', async () => {
    const res = await run(EMPTY);
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.stdout).toMatch(/Abstained .* verified zero items/);
    expect(res.stdout).toContain(
      '0 cells: the model declares no endpoints; no suite written.',
    );
    // The AGENTS.md new-gate checklist: name the first fix step.
    expect(res.stdout).toMatch(/Declare at least one endpoint/);
    expect(res.stdout).not.toContain('Wrote ');
    expect(res.spec).toBeNull();
  });

  it('abstains with exit 3 under --json, naming the outcome', async () => {
    const res = await run(EMPTY, ['--json']);
    expect(res.code).toBe(EXIT_ABSTAINED);
    const body = JSON.parse(res.stdout);
    expect(body.outcome).toBe('abstained');
    expect(body.abstained).toBe(true);
    expect(body.checked).toBe(0);
    expect(body.exitCode).toBe(EXIT_ABSTAINED);
    expect(body.firstStep).toMatch(/Declare at least one endpoint/);
    expect(body.message).toMatch(/0 cells: the model declares no endpoints/);
    expect(body.cells).toEqual([]);
    expect(res.spec).toBeNull();
  });

  it('control: a 1-cell model still writes its suite and exits 0', async () => {
    const res = await run(ONE_CELL);
    expect(res.code).toBe(0);
    expect(res.stdout).toMatch(/Wrote 1 cell test\(s\)/);
    expect(res.stdout).not.toMatch(/abstained/i);
    expect(res.spec).toContain('admin@a -> a: GET /x is allowed');
  });

  it('control: a 1-cell model exits 0 under --json', async () => {
    const res = await run(ONE_CELL, ['--json']);
    expect(res.code).toBe(0);
    const body = JSON.parse(res.stdout);
    expect(body.cells).toHaveLength(1);
    // Additive denominator fields; the existing keys keep their shape.
    expect(body.checked).toBe(1);
    expect(body.abstained).toBe(false);
    expect(body.outcome).toBeUndefined();
  });
});
