// <canary-tag-groups> -- tests grouped by a configured tag prefix: promotions,
// releases, campaigns, manual cases (#1151, S7). What a prefix means belongs
// to the project; nothing here knows one.

import { CanaryPanel, el } from '../panel.js';
import { limited, table } from '../lists.js';
import { countable } from '../suites.js';
import { byTag, cellText, isFailing } from '../tally.js';

/** @import { SiteFeed, TagGroup } from '../../contracts/records.d.mts' */
/** @typedef {import('../tally.js').TagRow} TagRow */

/**
 * @param {TagRow} a
 * @param {TagRow} b
 */
const failingFirst = (a, b) =>
  Number(isFailing(b.cell)) - Number(isFailing(a.cell)) ||
  a.key.localeCompare(b.key, undefined, { numeric: true });

/** @param {TagRow} g */
function row(g) {
  const { text, state } = cellText(g.cell);
  return el(
    'tr',
    {},
    el('th', { scope: 'row' }, g.key),
    el('td', {}, el('span', state ? { 'data-state': state } : {}, text)),
    el('td', {}, String(g.suites)),
    el('td', {}, g.last),
  );
}

export class TagGroups extends CanaryPanel {
  get heading() {
    return 'Tests by tag';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const configured = doc.tag_groups ?? [];
    if (configured.length === 0)
      return {
        nodes: [],
        abstentions: [
          'No tag groups are configured. List tagGroups in canary-site.config.json.',
        ],
      };
    const now = this.now();
    const { suites, left } = countable(doc, now);
    const notes = left ? [left] : [];
    if (suites.length === 0)
      return {
        nodes: [],
        abstentions: ['No suite has a current run to count.', ...notes],
      };
    const section = (/** @type {TagGroup} */ { prefix, label }) => {
      const groups = byTag(prefix, suites, now).sort(failingFirst);
      const body = groups.length
        ? limited(groups, 'tags', (some, more) =>
            table(
              label + more,
              ['Tag', 'Passed', 'Suites', 'Last run'],
              some.map((g) => row(g)),
            ),
          )
        : [el('p', {}, `No test in a counted run is tagged ${prefix}:….`)];
      return el('section', {}, el('h3', {}, label), ...body);
    };
    return {
      nodes: [
        el(
          'p',
          { class: 'muted' },
          "Only tags seen in each suite's latest run are listed, so a tag with no tests cannot appear.",
        ),
        ...configured.map(section),
      ],
      abstentions: notes,
    };
  }
}
