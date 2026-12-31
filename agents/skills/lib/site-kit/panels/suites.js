// <canary-suites> -- one row per suite, failing ones first (#1151, criteria 9
// and 10). suite-facts.js judges them; suite-row.js draws one.

import { limited, rowsList } from '../lists.js';
import { CanaryPanel } from '../panel.js';
import { suiteFacts } from '../suite-facts.js';
import { suiteRow } from './suite-row.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */

export class Suites extends CanaryPanel {
  get heading() {
    return 'Suites';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const { suites, facts, abstentions } = suiteFacts(doc, this.now());
    const rows = suites.map((s) => suiteRow(s, facts));
    return {
      nodes: rows.length ? limited(rows, 'suites', rowsList) : [],
      abstentions,
    };
  }
}
