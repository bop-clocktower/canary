// <canary-pillars> -- every assessment side by side, never a composite (#1151
// phase 3, D6, ADR 0036, criterion 20). A not-assessed measure shows its
// reason as text and announces it; an absent value is "—", never 0.

import { CanaryPanel, el } from '../panel.js';
import { limited, rowsList } from '../lists.js';
import { formatMeasure, isRegisterMarker } from '../model.js';
import { prefixOf } from '../suites.js';
import { count, title } from '../words.js';

/** @import { Assessment, SiteFeed } from '../../contracts/records.d.mts' */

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
 * @param {Assessment} a
 * @param {string} prefix
 */
function row(a, prefix) {
  const silent = a.status === 'not-assessed';
  return el(
    'li',
    { 'data-state': a.status, class: 'pair' },
    el('strong', {}, prefix + title(a.metric)),
    el(
      'div',
      {},
      el('span', { class: 'state' }, SAID[a.status]),
      silent
        ? `: ${a.reason}`
        : el('span', { class: 'num' }, `, ${formatMeasure(a.value, a.unit)}`),
      el(
        'p',
        { class: 'about' },
        silent ? a.source : `${a.source}, ${evidence(a.evidence)}`,
      ),
    ),
  );
}

export class Pillars extends CanaryPanel {
  get heading() {
    return 'Test quality';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    // <canary-flaky-skipped> says why the register was not read.
    const measures = doc.assessments.filter((a) => !isRegisterMarker(a));
    if (measures.length === 0)
      return { nodes: [], abstentions: ['No assessments in the feed.'] };
    const prefix = prefixOf(doc);
    const sorted = measures.sort(order);
    const silent = sorted.filter((a) => a.status === 'not-assessed').length;
    return {
      nodes: limited(
        sorted.map((a) => row(a, prefix(a.scope))),
        'measures',
        rowsList,
      ),
      abstentions: silent
        ? [
            `${count(silent, 'measure was', 'measures were')} not assessed; the reason is beside each.`,
          ]
        : [],
    };
  }
}
