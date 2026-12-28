/**
 * savant's JUnit reports live in a private per-run directory (audit pass 2
 * finding F7, CWE-377/379).
 *
 * The runner wrote and read `os.tmpdir()/savant-junit.xml`, a fixed name in a
 * shared directory on Linux. Another local user could pre-create it and have
 * savant parse their XML as this run's outcomes; concurrent runs clobbered
 * each other; and a run whose pytest wrote nothing read the previous run's
 * report, a stale verdict.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  privateJunitPath,
  runPytestSuite,
} from '../claude-code/savant/scripts/runner.mjs';

const made: string[] = [];
afterEach(() => {
  for (const p of made.splice(0))
    fs.rmSync(path.dirname(p), { recursive: true, force: true });
});
const fresh = (name: string) => {
  const p = privateJunitPath(name);
  made.push(p);
  return p;
};

const STALE =
  '<testsuite><testcase classname="t" name="test_old">' +
  '<failure message="x"/></testcase></testsuite>';

describe('savant JUnit paths', () => {
  it('gives every run its own private directory, never a shared fixed name', () => {
    const a = fresh('savant-junit.xml');
    const b = fresh('savant-junit.xml');
    expect(a).not.toBe(b);
    expect(path.dirname(a)).not.toBe(os.tmpdir());
    expect(path.basename(a)).toBe('savant-junit.xml');
    expect(fs.statSync(path.dirname(a)).mode & 0o777).toBe(0o700);
  });

  it('never reads a report left over from before the run', () => {
    const junit = fresh('savant-junit.xml');
    fs.writeFileSync(junit, STALE);
    // A "pytest" that writes no report at all.
    const out = runPytestSuite([process.execPath, '-e', ''], junit);
    expect(out).toEqual({});
  });
});
