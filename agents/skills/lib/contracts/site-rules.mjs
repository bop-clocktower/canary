// Cross-field rules of the fields the QA site showcase added to
// canary.site/1 (#1151): a real `expires_on`, and declared lists whose keys
// do not repeat. Apart from rules.mjs because that file is near the perf
// file-length threshold. As there, a field of the wrong type is the schema's
// error to report, not a second error here.
//
// Also the feed's cross-record WARNINGS. canary.site/1 shipped in v9.1.0
// without them, so as errors they would refuse feeds that used to pass.

import { isPlainObject } from './schema-check.mjs';
import { DATE_RE, isCalendarDate } from './field-checks.mjs';

/** @import { RunRecord, Scope, SiteFeed } from './records.d.mts' */
/** @import { Problem, Rec } from './validator.d.mts' */

/**
 * @param {Rec} site
 * @param {string} key
 * @returns {unknown[]}
 */
const rowsOf = (site, key) => (Array.isArray(site[key]) ? site[key] : []);

/**
 * Rule `real-dates` on `register[].expires_on`, a day rather than an instant.
 * @param {Rec} site
 */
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
 * @type {(list: string, key: string) => (site: Rec) => Problem[]}
 */
const uniqueKeys = (list, key) => (site) => {
  /** @type {Map<string, number>} */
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

/**
 * Every violation of these rules in a site feed.
 * @param {Rec} site
 */
export const showcaseErrors = (site) => RULES.flatMap((rule) => rule(site));

/** @param {Scope} scope */
const scopeLabel = ({ id, env }) => `${id}/${env}`;
/** @param {Scope} scope */
const scopeKey = ({ id, env }) => JSON.stringify([id, env]);
/** @param {RunRecord} r */
const suiteKey = (r) => `${scopeKey(r.scope)}${r.run.suite}`;

/**
 * One run whatever its shard, as canary-starling and the site kit read it (#1148).
 * @param {RunRecord} record
 */
const logicalId = ({ run }) =>
  run.shard ? run.id.replace(/-s\d+of\d+$/, '') : run.id;

/**
 * Rule `scope-listed`: every run's scope is one the feed says it covers.
 * @param {SiteFeed} site
 */
function unlistedScopes({ scopes, runs }) {
  const listed = new Set(scopes.map(scopeKey));
  return runs.flatMap((r, i) =>
    listed.has(scopeKey(r.scope))
      ? []
      : [
          {
            path: `runs[${i}].scope`,
            message: `${scopeLabel(r.scope)} is not in scopes`,
          },
        ],
  );
}

/**
 * Rule `latest-has-results`: every shard of a suite's latest run carries them.
 * @param {SiteFeed} site
 */
function latestWithoutResults({ runs }) {
  /** @type {Map<string, { at: number, id: string }>} */
  const latest = new Map();
  for (const r of runs) {
    const at = Date.parse(r.run.finished_at);
    const best = latest.get(suiteKey(r));
    if (!best || at > best.at)
      latest.set(suiteKey(r), { at, id: logicalId(r) });
  }
  return runs.flatMap((r, i) =>
    r.results !== null ||
    /** @type {{ id: string }} */ (latest.get(suiteKey(r))).id !== logicalId(r)
      ? []
      : [
          {
            path: `runs[${i}].results`,
            message: `is null on the latest run of suite ${JSON.stringify(r.run.suite)} in ${scopeLabel(r.scope)}`,
          },
        ],
  );
}

/**
 * Rule `flaky-in-window`: a test cannot flake in more runs than were read.
 * @param {SiteFeed} site
 */
const flakyAboveWindow = ({ flaky }) =>
  flaky.flatMap(({ flaky_runs: n, window_runs: max }, i) =>
    n <= max
      ? []
      : [
          {
            path: `flaky[${i}].flaky_runs`,
            message: `is ${n} but window_runs is ${max}`,
          },
        ],
  );

/**
 * Every warning on a site feed that already passed the schema and rules.
 * @param {SiteFeed} site
 */
export const siteWarnings = (site) =>
  [unlistedScopes, latestWithoutResults, flakyAboveWindow].flatMap((rule) =>
    rule(site),
  );
