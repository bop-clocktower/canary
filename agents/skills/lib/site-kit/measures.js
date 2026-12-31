// measures -- every assessment in words, worst first (#1151 phase 3, D6). No
// DOM here. Never a composite (ADR 0036); an absent value is "—", never 0.

import { formatMeasure, isRegisterMarker } from './model.js';
import { prefixOf } from './suites.js';
import { title } from './words.js';

/** @import { Assessment, SiteFeed } from '../contracts/records.d.mts' */

/** @type {Record<Assessment['status'], string>} */
const SAID = {
  critical: 'Critical',
  degraded: 'Degraded',
  observed: 'Observed',
  healthy: 'Healthy',
  'not-assessed': 'Not assessed',
};
const WORST_FIRST = Object.keys(SAID);

/** @param {Assessment['evidence']} e */
const evidence = (e) =>
  `evidence: ${e.tier ?? 'not graded'}${e.denominator === null ? '' : ` over ${e.denominator}`}`;

/**
 * @param {Assessment} a
 * @param {Assessment} b
 */
const order = (a, b) =>
  WORST_FIRST.indexOf(a.status) - WORST_FIRST.indexOf(b.status) ||
  a.metric.localeCompare(b.metric) ||
  a.source.localeCompare(b.source);

/**
 * The feed's measures. <canary-flaky-skipped> says why the register was not
 * read, so that marker is left out here.
 * @param {SiteFeed} doc
 */
export function measuresOf(doc) {
  const prefix = prefixOf(doc);
  return doc.assessments
    .filter((a) => !isRegisterMarker(a))
    .sort(order)
    .map((a) => ({
      name: prefix(a.scope) + title(a.metric),
      status: a.status,
      said: SAID[a.status],
      reason: a.status === 'not-assessed' ? a.reason : null,
      value: formatMeasure(a.value, a.unit),
      from:
        a.status === 'not-assessed'
          ? a.source
          : `${a.source}, ${evidence(a.evidence)}`,
    }));
}
