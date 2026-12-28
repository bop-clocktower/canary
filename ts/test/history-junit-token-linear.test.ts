/**
 * Tokenizing a JUnit report in linear time (#1541, CWE-1333).
 *
 * Each start of an unterminated tag, comment or CDATA section used to scan to
 * the end of the input before failing, so a run of them cost O(n^2). The PI
 * case passes the CLI's well-formedness check, so `canary history record`
 * reaches it.
 *
 * Asserted as a growth ratio, not a wall-clock budget (#2063): 8x the run
 * costs ~8x on the linear tokenizer and ~64x on a quadratic one, on an idle
 * laptop or a loaded runner alike. The regex runs synchronously, so a vitest
 * timeout cannot interrupt it: the sizes keep a quadratic regression to
 * seconds per call, so it fails the ratio rather than hanging the suite.
 */

import { describe, expect, it } from 'vitest';

import { readJunitReport } from '../src/history/formats/junit-report.js';
import { isWellFormedXml } from '../src/util/xml.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

const ctx = { suite: 's', repo: 'r', branch: 'b', commitSha: 'c', nowMs: 0 };

const readOf = (xml: (m: number) => string) => (m: number) => {
  const text = xml(m);
  return () => readJunitReport(text, ctx);
};

describe('JUnit tokenizer stays linear on unterminated markup', () => {
  it.each([
    ['unclosed tags', '<a ', 4_000],
    ['unclosed double-quoted attributes', '<a "', 2_500],
    ['unclosed single-quoted attributes', "<a '", 2_500],
    ['unclosed comments', '<!--', 6_000],
    ['unclosed CDATA sections', '<![CDATA[', 6_000],
  ])(
    'reads a run of %s in linear time',
    (_label, unit, n) => {
      expectScaling(readOf((m) => `<testsuites>${unit.repeat(n * m)}`));
    },
    SCALING_TIMEOUT_MS,
  );

  it(
    'reads one unclosed long tag name in linear time',
    () => {
      expectScaling(readOf((m) => `<testsuites><${'a'.repeat(6_000 * m)}`));
    },
    SCALING_TIMEOUT_MS,
  );

  it(
    'reads a well-formed report hiding tags in a PI in linear time',
    () => {
      const xml = (m: number) =>
        `<testsuites><?x ${'<a '.repeat(4_000 * m)}' ?></testsuites>`;
      expect(isWellFormedXml(xml(8))).toBe(true);
      expectScaling(readOf(xml));
    },
    SCALING_TIMEOUT_MS,
  );
});

describe('JUnit tokenizer keeps well-formed tokens', () => {
  it('reads an attribute value holding < and > as one tag', () => {
    const xml =
      '<testsuites><testcase name="a" classname="k">' +
      '<failure message="1 &lt; 2 > 0, raw < too"/></testcase></testsuites>';
    const { results } = readJunitReport(xml, ctx);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      test_name: 'k::a',
      status: 'failed',
      error_text: '1 < 2 > 0, raw < too',
    });
  });
});
