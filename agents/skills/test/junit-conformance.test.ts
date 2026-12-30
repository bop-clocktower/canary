// The JUnit corpus against the two skill readers (#2084). The engine's reader
// runs it in ts/test/junit-conformance.test.ts and npm's in
// npm/scripts/__tests__/junit-conformance.test.js, so a report one of them
// reads differently fails there and not in a user's pipeline.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  nodeIdToKey,
  parseJunitXml,
} from '../claude-code/savant/scripts/runner.mjs';
import { junitCases } from '../claude-code/unquarantine/scripts/results.mjs';

type Case = {
  classname: string;
  name: string;
  file: string;
  outcome: string;
  readers?: Record<string, string>;
};
const corpus = JSON.parse(
  readFileSync(
    new URL('./fixtures/junit-conformance.json', import.meta.url),
    'utf8',
  ),
) as { documents: { id: string; xml: string; cases: Case[] }[] };

const RANK = ['fail', 'flaky', 'skipped', 'pass'];
const SAVANT: Record<string, string> = {
  passed: 'pass',
  failed: 'fail',
  error: 'fail',
  skipped: 'skipped',
};

describe('JUnit conformance corpus: the skill readers', () => {
  it('holds every document', () => {
    expect(corpus.documents.map((d) => [d.id, d.cases.length])).toEqual([
      ['pytest-xunit2', 14],
      ['pytest-xunit1', 14],
      ['pytest-rerunfailures', 2],
      ['surefire-retries', 2],
      ['quoting', 4],
    ]);
  });

  it.each(corpus.documents)('unquarantine reads $id', ({ xml, cases }) => {
    // A test reported twice is one test, with the worse of its outcomes.
    const seen = new Map<string, string>();
    for (const c of junitCases(xml)) {
      const key = JSON.stringify([c.file, ...c.titlePath]);
      const outcome = c.outcome === 'pass' && c.repeated ? 'flaky' : c.outcome;
      const before = seen.get(key) ?? 'pass';
      seen.set(
        key,
        RANK.indexOf(outcome) < RANK.indexOf(before) ? outcome : before,
      );
    }
    expect([...seen]).toEqual(
      cases.map((c) => [
        JSON.stringify([c.file, c.classname, c.name]),
        c.readers?.unquarantine ?? c.outcome,
      ]),
    );
  });

  it.each(corpus.documents)('savant reads $id', ({ xml, cases }) => {
    const got = Object.entries(parseJunitXml(xml)).map(([key, outcome]) => [
      key,
      SAVANT[outcome as string],
    ]);
    expect(got).toEqual(
      cases.map((c) => [
        `${c.classname}::${c.name}`,
        c.readers?.savant ?? c.outcome,
      ]),
    );
  });

  it('gives savant the key it builds from the pytest node id', () => {
    const id = 'tests/test_orders.py::TestRefund::test_part[a&b<c>]';
    const xml =
      '<testcase classname="tests.test_orders.TestRefund" name="test_part[a&amp;b&lt;c&gt;]"/>';
    expect(Object.keys(parseJunitXml(xml))).toEqual([nodeIdToKey(id)]);
  });
});
