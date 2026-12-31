// lists -- long lists and tables, kept to about one screen (#1151, S8).
//
// Ten rows, then a native <details> that names the full count. Nothing is
// dropped, and the control works from the keyboard with no script of ours.

import { el } from './panel.js';

const ROWS_SHOWN = 10;

/**
 * `render(items)` for the first ten, and again inside <details> for the rest.
 * Returns nodes. The second call gets ', continued' to add to a table's label,
 * so two regions never share a name. `noun` is plural: "Show 5 more of 15 features".
 * @template T
 * @param {T[]} items
 * @param {string} noun
 * @param {(some: T[], more: string) => Node} render
 * @returns {Node[]}
 */
export function limited(items, noun, render) {
  const rest = items.slice(ROWS_SHOWN);
  const first = render(items.slice(0, ROWS_SHOWN), '');
  if (rest.length === 0) return [first];
  const more = `Show ${rest.length} more of ${items.length} ${noun}`;
  return [
    first,
    el('details', {}, el('summary', {}, more), render(rest, ', continued')),
  ];
}

/** @param {Array<Node | string>} items */
export const rowsList = (items) => el('ul', { class: 'rows' }, ...items);

/**
 * A table in a region that scrolls sideways on its own, so a wide one never
 * scrolls the page. `head` is column names; `rows` are <tr> elements.
 * @param {string} label
 * @param {string[]} head
 * @param {Node[]} rows
 */
export const table = (label, head, rows) =>
  el(
    'div',
    { class: 'scroll', role: 'region', 'aria-label': label, tabindex: '0' },
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h))),
      ),
      el('tbody', {}, ...rows),
    ),
  );
