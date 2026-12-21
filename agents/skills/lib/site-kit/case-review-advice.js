// case-review-advice -- where the advice lands (#1884 phase 3, spec "The page":
// advice; criteria 14, 15 and 20).
//
// The live region is made once and kept, and holds only the summary, so a
// screen reader hears one sentence per change (as panel.js does). Everything
// else is replaced beside it. Text goes in only through el(), never as HTML.

import { limited } from './lists.js';
import { el } from './panel.js';

/**
 * @typedef {{ at: number, name: string, notes: string[] }} Group
 * @typedef {{
 *   summary: string,
 *   extra: string[],
 *   groups: Group[],
 *   unread?: { row: number, reason: string }[],
 * }} View
 */

/** One case's notes under its name. */
const group = ({ name, notes }) =>
  el(
    'section',
    { class: 'case-notes' },
    el('h3', {}, name),
    el('ul', {}, ...notes.map((n) => el('li', {}, n))),
  );

const groupList = (groups) => el('div', {}, ...groups.map(group));

const unreadList = (rows) =>
  el(
    'ul',
    { class: 'unread' },
    ...rows.map(({ row, reason }) => el('li', {}, `Row ${row}: ${reason}`)),
  );

/** A long list, ten at a time, marked so its "Show more" can be found again. */
const part = (name, items, noun, render) =>
  el('div', { 'data-list': name }, ...limited(items, noun, render));

/**
 * The nodes beside the live region: extra lines, unread rows, then notes.
 *
 * @param {View} view
 */
function details({ extra, groups, unread = [] }) {
  return [
    ...extra.map((line) => el('p', {}, line)),
    unread.length ? part('unread', unread, 'unread rows', unreadList) : null,
    part('cases', groups, 'cases', groupList),
  ].filter((n) => n !== null);
}

/** The lists whose "Show more" is open, by name. */
const openLists = (root) =>
  new Set(
    [...root.querySelectorAll('[data-list] > details[open]')].map((d) =>
      d.parentElement?.getAttribute('data-list'),
    ),
  );

/** Opens again each "Show more" that was open before the lists were replaced. */
function keepOpen(root, open) {
  for (const name of open)
    root
      .querySelector(`[data-list="${name}"] > details`)
      ?.setAttribute('open', '');
}

/** The advice area: `node` to place once, `show(view)` on every change. */
export function adviceArea() {
  const live = el('p', { role: 'status', 'aria-live': 'polite' });
  const rest = el('div', { class: 'advice-notes' });
  const node = el(
    'section',
    { class: 'advice', 'aria-labelledby': 'advice-heading' },
    el('h2', { id: 'advice-heading' }, 'Advice'),
    live,
    rest,
  );
  /** @param {View} view */
  const show = (view) => {
    const open = openLists(rest);
    live.textContent = view.summary;
    rest.replaceChildren(...details(view));
    keepOpen(rest, open);
  };
  return { node, show };
}
