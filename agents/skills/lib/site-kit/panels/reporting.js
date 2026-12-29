// <canary-reporting> -- what this project reports, one row per item of the
// reporting standard (#1151, S13). A difference between projects is a row with
// a fix here, instead of a blank panel nobody can explain.

import { CanaryPanel, el } from '../panel.js';
import { standardItems, STATE_TEXT } from '../standard.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { StandardRow } from '../../site-kit.types.d.mts' */

/** @param {StandardRow} found */
const row = ({ item, label, state, detail, why }) =>
  el(
    'tr',
    { 'data-item': item },
    el('th', { scope: 'row' }, label),
    el(
      'td',
      {},
      el('strong', { class: 'pill', 'data-state': state }, STATE_TEXT[state]),
      ' ',
      // One cell, so the row fits a phone without a third column.
      el('span', { class: 'muted' }, [detail, why].filter(Boolean).join('. ')),
    ),
  );

export class Reporting extends CanaryPanel {
  get heading() {
    return 'What this project reports';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const head = ['Item', 'State'].map((h) => el('th', { scope: 'col' }, h));
    return {
      nodes: [
        el(
          'table',
          { class: 'facts' },
          el('thead', {}, el('tr', {}, ...head)),
          el('tbody', {}, ...standardItems(doc).map(row)),
        ),
      ],
      abstentions: doc.runs.length
        ? []
        : ['No runs in the feed, so no test could report anything.'],
    };
  }
}
