// Cross-field rules of the fields the QA site showcase added to
// canary.site/1 (#1151): a real `expires_on`, and declared lists whose keys
// do not repeat. Apart from rules.mjs because that file is near the perf
// file-length threshold. As there, a field of the wrong type is the schema's
// error to report, not a second error here.

import { isPlainObject } from './schema-check.mjs';
import { DATE_RE, isCalendarDate } from './field-checks.mjs';

const rowsOf = (site, key) => (Array.isArray(site[key]) ? site[key] : []);

/** Rule `real-dates` on `register[].expires_on`, a day rather than an instant. */
function expiryDates(site) {
  return rowsOf(site, 'register').flatMap((row, i) => {
    const value = isPlainObject(row) ? row.expires_on : undefined;
    if (typeof value !== 'string' || !DATE_RE.test(value)) return [];
    if (isCalendarDate(value)) return [];
    return [
      {
        path: `register[${i}].expires_on`,
        message: `${JSON.stringify(value)} matches the date pattern but is not a real date`,
      },
    ];
  });
}

/**
 * Rule `unique-keys`: a declared list names each key once. A repeated slug or
 * prefix would give a page two rows for one thing, with two names.
 */
const uniqueKeys = (list, key) => (site) => {
  const first = new Map();
  return rowsOf(site, list).flatMap((row, i) => {
    const value = isPlainObject(row) ? row[key] : undefined;
    if (typeof value !== 'string') return [];
    if (!first.has(value)) {
      first.set(value, i);
      return [];
    }
    return [
      {
        path: `${list}[${i}].${key}`,
        message: `${JSON.stringify(value)} is already declared at ${list}[${first.get(value)}]`,
      },
    ];
  });
};

const RULES = [
  expiryDates,
  uniqueKeys('features', 'slug'),
  uniqueKeys('tag_groups', 'prefix'),
];

/** Every violation of these rules in a site feed. */
export const showcaseErrors = (site) => RULES.flatMap((rule) => rule(site));
