/**
 * The shared JUnit corpus against the engine's history reader (#2084). The
 * corpus lives with the skills, whose two readers run it in
 * agents/skills/test/junit-conformance.test.ts; ts/src cannot import skill
 * code, so it is read here by a repo-root path.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  countJunitResults,
  isJunitReport,
  readJunitReport,
} from '../src/history/formats/junit-report.js';

type Case = {
  classname: string;
  name: string;
  file: string;
  outcome: string;
  readers?: Record<string, string>;
};
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const corpus = JSON.parse(
  readFileSync(
    join(REPO_ROOT, 'agents/skills/test/fixtures/junit-conformance.json'),
    'utf8',
  ),
) as { documents: { id: string; xml: string; cases: Case[] }[] };

const STATUS: Record<string, string> = {
  pass: 'passed',
  fail: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
};
const ctx = {
  suite: 's',
  repo: 'r',
  branch: 'main',
  commitSha: 'abc1234',
  nowMs: 0,
};

describe('JUnit conformance corpus: the history reader', () => {
  it('holds every document', () => {
    expect(corpus.documents).toHaveLength(5);
  });

  it.each(corpus.documents)('reads $id', ({ xml, cases }) => {
    expect(isJunitReport(xml)).toBe(true);
    expect(countJunitResults(xml)).toBe(cases.length);
    const { results } = readJunitReport(xml, ctx);
    expect(results.map((r) => [r.test_file, r.test_name, r.status])).toEqual(
      cases.map((c) => [
        c.file,
        `${c.classname}::${c.name}`,
        STATUS[c.readers?.history ?? c.outcome],
      ]),
    );
  });
});
