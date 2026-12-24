// case-review-download -- the written cases as a CSV file, made in the page
// (#1884 phase 3, P11, C11).
//
// A link to a blob: address the page makes itself. Following it is not a
// request to anywhere, so the page's connect-src 'none' still holds; the
// real-browser test proves no request leaves (criterion 13).

import { writeCases } from './case-review/cases.js';
import { el } from './panel.js';

/** @import { Case } from './case-review/review.d.mts' */

/**
 * A link that saves `cases()` as CSV. The address is made on each click, so a
 * second click saves what is written then, and the one before is released.
 * `refresh()` sets its label; the page keeps one link and refreshes it.
 *
 * @param {() => Case[]} cases
 * @param {() => void} onSaved
 */
export function downloadLink(cases, onSaved) {
  /** @type {string | null} */
  let href = null;
  const link = /** @type {HTMLAnchorElement} */ (
    el('a', { href: '#', download: 'cases.csv', class: 'download' })
  );
  link.addEventListener('click', () => {
    if (href) URL.revokeObjectURL(href);
    href = URL.createObjectURL(
      new Blob([writeCases(cases())], { type: 'text/csv' }),
    );
    link.href = href;
    onSaved();
  });
  const refresh = () => {
    const n = cases().length;
    link.textContent = `Download ${n} written case${n === 1 ? '' : 's'}`;
    link.hidden = n === 0;
  };
  return { node: link, refresh };
}
