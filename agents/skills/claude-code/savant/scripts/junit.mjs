// junit -- where savant has pytest write its JUnit report, and what it reads
// back from it.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { junitTestcases } from '../../../lib/junit-cases.mjs';

// JUnit artifacts go to the OS temp dir, never the user's repo root.
/**
 * A JUnit report path inside a fresh private (0700) directory, one per run
 * (audit F7, CWE-377/379). A fixed name in the shared temp dir let another
 * local user pre-create the report savant then parsed as this run's outcomes,
 * and let concurrent runs clobber each other.
 */
export function privateJunitPath(name) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'savant-')), name);
}

function outcomeOf(body) {
  if (body.includes('<failure')) return 'failed';
  if (body.includes('<error')) return 'error';
  return body.includes('<skipped') ? 'skipped' : 'passed';
}

/**
 * Parse a pytest JUnit XML string into { "classname::name": outcome }.
 * Outcome is one of passed | failed | error | skipped. JUnit is machine-
 * generated and shallow, so a scan over <testcase> elements is sufficient and
 * keeps the skill dependency-free.
 * @param {string} xml
 * @returns {Record<string,string>}
 */
export function parseJunitXml(xml) {
  const outcomes = {};
  for (const { classname, name, body } of junitTestcases(xml))
    outcomes[`${classname}::${name}`] = outcomeOf(body);
  return outcomes;
}
