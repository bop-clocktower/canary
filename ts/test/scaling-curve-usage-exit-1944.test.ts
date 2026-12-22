/**
 * `canary scaling-curve` on a points file it cannot read (#1944).
 *
 * Exit 1 is a real finding, so a malformed file must not crash into it. Usage /
 * unreadable input is exit 2 (ADR 0009): one line on stderr, no stack, and no
 * bytes of the file echoed back (ADR 0051). Well-formed but unusable data is
 * still the fit's abstention, exit 3.
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

/** Writes `body` (or nothing, for `null`) and runs the command on it. */
async function runRaw(body: string | null) {
  const home = mkTmp();
  try {
    const f = join(home, 'points.json');
    if (body !== null) writeFileSync(f, body, 'utf-8');
    return await invokeCanary(['scaling-curve', f]);
  } finally {
    rmTmp(home);
  }
}

describe('canary scaling-curve: a points file it cannot read (#1944)', () => {
  it.each([
    ['a bare JSON array', '[]', /expected JSON \{"points": \[\.\.\.\]\}/],
    ['CSV with no header', '1000,1\n2000,2\n', /size,value header/],
    ['JSON with no points array', '{"metric":"x"}', /"points" array/],
    ['a point that is not an object', '{"points":[null]}', /\{size, value\}/],
    ['invalid JSON', '{"points": [SECRET-BYTES', /not valid JSON/],
  ])('exits 2 on %s, with one line and no stack', async (_n, body, msg) => {
    const res = await runRaw(body);
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(msg);
    expect(res.stderr).not.toMatch(/\n\s+at /);
    expect(res.stderr.trim().split('\n')).toHaveLength(1);
    expect(res.stdout).toBe('');
  });

  it('never echoes the bytes of a malformed file', async () => {
    const res = await runRaw('{"points": [SECRET-BYTES');
    expect(res.stderr).not.toMatch(/SECRET/);
  });

  it('exits 2 on a missing file, naming the errno', async () => {
    const res = await runRaw(null);
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/cannot read the points file .*: ENOENT/);
    expect(res.stderr).not.toMatch(/\n\s+at /);
  });

  it('shows a control character in the path as inert text', async () => {
    const res = await invokeCanary(['scaling-curve', 'no\u001b[31msuch.csv']);
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/cannot read the points file/);
    expect(res.stderr).not.toContain('\u001b');
  });

  it('still abstains (exit 3), not exit 2, on {"points": []}', async () => {
    const res = await runRaw('{"points": []}');
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.stdout).toMatch(/INSUFFICIENT_DATA/);
  });

  it('abstains (exit 3) on a non-numeric point, naming the rule', async () => {
    const res = await runRaw('size,value\nabc,1\n2000,2\n');
    expect(res.code).toBe(EXIT_ABSTAINED);
    expect(res.stdout).toMatch(/not a positive finite number/);
  });
});
