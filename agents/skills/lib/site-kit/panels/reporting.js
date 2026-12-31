// <canary-reporting> -- what this project does not report, or only in part,
// each with its fix, then what it does (#1151, S13). A difference between
// projects is a row with a fix here, instead of a blank panel nobody can
// explain.

import { CanaryPanel, el } from '../panel.js';
import { rowsList } from '../lists.js';
import { isGap, standardItems, STATE_TEXT } from '../standard.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { ItemState, StandardRow } from '../../site-kit.types.d.mts' */

/** @param {StandardRow} found */
const gap = ({ item, label, state, detail, why }) =>
  el(
    'li',
    { 'data-item': item, 'data-state': state, class: 'pair' },
    el('strong', {}, label),
    el(
      'div',
      {},
      el('span', { class: 'state' }, STATE_TEXT[state]),
      detail ? `: ${detail}` : null,
      why ? el('p', { class: 'about' }, why) : null,
    ),
  );

/**
 * Every item in one state, in one sentence.
 * @param {StandardRow[]} items
 * @param {ItemState} state
 */
function together(items, state) {
  const some = items.filter((i) => i.state === state);
  if (some.length === 0) return [];
  const parts = some.flatMap(({ item, label, detail, why }, i) => [
    i ? ', ' : '',
    el(
      'span',
      { 'data-item': item, 'data-state': state },
      `${label} (${why ?? detail})`,
    ),
  ]);
  return [el('p', { class: 'note' }, `${STATE_TEXT[state]}: `, ...parts, '.')];
}

export class Reporting extends CanaryPanel {
  get heading() {
    return 'Not measured, or only partly';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const items = standardItems(doc);
    const gaps = items.filter(isGap);
    return {
      nodes: [
        gaps.length
          ? rowsList(gaps.map(gap))
          : el(
              'p',
              { class: 'note' },
              'Nothing is missing: this project reports every item that applies to it.',
            ),
        ...together(items, 'reported'),
        ...together(items, 'not-applicable'),
      ],
      abstentions: doc.runs.length
        ? []
        : ['No runs in the feed, so no test could report anything.'],
    };
  }
}
