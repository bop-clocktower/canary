/**
 * Node's own `junit` reporter writes no file name, and `canary-starling` leaves
 * out a run whose tests have none. This reporter adds it (#1151).
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readJunitReport } from '../src/history/formats/junit-report.js';

const REPORTER = join(
  import.meta.dirname,
  '..',
  '..',
  'scripts',
  'node-junit-reporter.mjs',
);

const CTX = {
  suite: 's',
  repo: 'o/r',
  branch: 'main',
  commitSha: 'abc',
  nowMs: 0,
};

const SUITE = `
import { describe, it } from 'node:test';
describe('outer <&"', () => {
  describe('inner', () => { it('passes', () => {}); });
  it('fails', () => { throw new Error('boom'); });
  it('skipped', { skip: 'why' }, () => {});
  it('todo', { todo: true }, () => {});
});
it('top level', () => {});
it('same', () => { throw new Error('first'); });
it('same', () => {});
describe('skipped whole', { skip: true }, () => { it('x', () => {}); });
`;

describe('node-junit-reporter', () => {
  let dir: string;
  let xml: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'node-junit-'));
    writeFileSync(join(dir, 'a.test.mjs'), SUITE);
    writeFileSync(join(dir, 'broken.test.mjs'), 'throw new Error("load");\n');
    const out = join(dir, 'out.xml');
    const env = { ...process.env };
    // Set inside a node:test child; it would change how the nested run reports.
    delete env['NODE_TEST_CONTEXT'];
    spawnSync(
      process.execPath,
      [
        '--test',
        `--test-reporter=${REPORTER}`,
        `--test-reporter-destination=${out}`,
        'a.test.mjs',
        'broken.test.mjs',
      ],
      { cwd: dir, env },
    );
    xml = readFileSync(out, 'utf8');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('gives every test a file', () => {
    const cases = xml.match(/<testcase /g) ?? [];
    expect(cases).toHaveLength(9);
    expect(xml.match(/<testcase [^>]*file="[^"]+"/g)).toHaveLength(9);
  });

  it('reads back through canary with the right names and statuses', () => {
    const { results } = readJunitReport(xml, CTX);
    const got = Object.fromEntries(results.map((t) => [t.test_name, t.status]));
    expect(got['outer <&" > inner::passes']).toBe('passed');
    expect(got['outer <&"::fails']).toBe('failed');
    expect(got['outer <&"::skipped']).toBe('skipped');
    expect(got['outer <&"::todo']).toBe('skipped');
    expect(got['top level']).toBe('passed');
  });

  it('keeps two tests with one name apart, so a failure is not a retry', () => {
    const { results } = readJunitReport(xml, CTX);
    const same = results.filter((t) => t.test_name.startsWith('same'));
    expect(same.map((t) => [t.test_name, t.status])).toEqual([
      ['same', 'failed'],
      ['same (2)', 'passed'],
    ]);
  });

  it('shows a describe that was skipped whole', () => {
    const { results } = readJunitReport(xml, CTX);
    const whole = results.find((t) => t.test_name === 'skipped whole');
    expect(whole?.status).toBe('skipped');
  });

  it('reports a file that does not load as a failure', () => {
    const { results } = readJunitReport(xml, CTX);
    const broken = results.filter((t) =>
      t.test_file.includes('broken.test.mjs'),
    );
    expect(broken.map((t) => t.status)).toEqual(['failed']);
  });
});
