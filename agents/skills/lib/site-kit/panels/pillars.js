// <canary-pillars> -- every assessment side by side, never a composite (#1151
// phase 3, D6, ADR 0036, criterion 20). A not-assessed measure shows its
// reason as text and announces it.

import { limited, rowsList } from '../lists.js';
import { measuresOf } from '../measures.js';
import { CanaryPanel, el } from '../panel.js';
import { count } from '../words.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */

/** @param {ReturnType<typeof measuresOf>[number]} measure */
const row = ({ name, status, said, reason, value, from }) =>
  el(
    'li',
    { 'data-state': status, class: 'pair' },
    el('strong', {}, name),
    el(
      'div',
      {},
      el('span', { class: 'state' }, said),
      status === 'not-assessed'
        ? `: ${reason}`
        : el('span', { class: 'num' }, `, ${value}`),
      el('p', { class: 'about' }, from),
    ),
  );

export class Pillars extends CanaryPanel {
  get heading() {
    return 'Test quality';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const measures = measuresOf(doc);
    if (measures.length === 0)
      return { nodes: [], abstentions: ['No assessments in the feed.'] };
    const silent = measures.filter((m) => m.status === 'not-assessed').length;
    return {
      nodes: limited(measures.map(row), 'measures', rowsList),
      abstentions: silent
        ? [
            `${count(silent, 'measure was', 'measures were')} not assessed; the reason is beside each.`,
          ]
        : [],
    };
  }
}
