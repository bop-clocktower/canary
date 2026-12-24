// <canary-failures-by-area> -- the latest run of each suite, broken down by
// area (#1151 phase 3, plan P1/P1a). Failed, quarantined (in the katana
// register) and not-run are separate columns, so a quarantine is never read
// as a failure or as a pass. A null area is a visible "(unassigned)" row.

import { CanaryPanel, el } from '../panel.js';
import { limited, rowsList, table } from '../lists.js';
import { ago, logicalRuns, scopeLabel } from '../model.js';

/** @import { Scope, SiteFeed, TestResult, TestStatus } from '../../contracts/records.d.mts' */
/** @import { LogicalRun } from '../../site-kit.types.d.mts' */
/**
 * @typedef {{ failed: number, quarantined: number, notRun: number }} AreaRow
 * @typedef {LogicalRun & { results: TestResult[] }} ListedRun
 */

/** @type {TestStatus[]} */
const FAILED = ['failed', 'timed_out'];
/** @type {TestStatus[]} */
const NOT_RUN = ['skipped', 'interrupted'];
const UNASSIGNED = '(unassigned)';

/**
 * @param {Scope} scope
 * @param {string} file
 * @param {string} title
 */
const testKey = (scope, file, title) =>
  [scope.id, scope.env, file, title].join('\u0000');

/**
 * @param {TestResult} test
 * @param {Scope} scope
 * @param {Set<string>} quarantined
 * @returns {keyof AreaRow | null}
 */
function bucketOf(test, scope, quarantined) {
  const failed = FAILED.includes(test.status);
  if (!failed && !NOT_RUN.includes(test.status)) return null;
  if (quarantined.has(testKey(scope, test.file, test.title)))
    return 'quarantined';
  return failed ? 'failed' : 'notRun';
}

/**
 * @param {ListedRun[]} latest
 * @param {Set<string>} quarantined
 */
function tally(latest, quarantined) {
  /** @type {Map<string, AreaRow>} */
  const areas = new Map();
  for (const run of latest)
    for (const test of run.results) {
      const bucket = bucketOf(test, run.scope, quarantined);
      if (!bucket) continue;
      const area = test.area ?? UNASSIGNED;
      const row = areas.get(area) ?? {
        failed: 0,
        quarantined: 0,
        notRun: 0,
      };
      row[bucket] += 1;
      areas.set(area, row);
    }
  return areas;
}

/** @param {Map<string, AreaRow>} areas */
function tableOf(areas) {
  const rows = [...areas]
    .sort(([a, x], [b, y]) => y.failed - x.failed || a.localeCompare(b))
    .map(([area, r]) =>
      el(
        'tr',
        {},
        el('td', {}, area),
        el('td', {}, String(r.failed)),
        el('td', {}, String(r.quarantined)),
        el('td', {}, String(r.notRun)),
      ),
    );
  return limited(rows, 'areas', (some) =>
    table(
      'Failures by area',
      ['Area', 'Failed', 'Quarantined', 'Not run'],
      some,
    ),
  );
}

/**
 * The failed tests themselves, with what each one checks when it says.
 * @param {ListedRun[]} latest
 * @param {Set<string>} quarantined
 * @param {number} now
 */
function failedTests(latest, quarantined, now) {
  const items = latest.flatMap((run) =>
    run.results
      .filter((t) => bucketOf(t, run.scope, quarantined) === 'failed')
      .map((t) =>
        el(
          'li',
          {},
          el('strong', {}, t.title),
          ' ',
          el('code', {}, t.file),
          el(
            'span',
            { class: 'muted' },
            ` · ${scopeLabel(run.scope)} · ${run.suite} · ${ago(run.finished, now)}`,
          ),
          t.description ? el('p', { class: 'about' }, t.description) : null,
        ),
      ),
  );
  return items.length ? limited(items, 'failed tests', rowsList) : [];
}

export class FailuresByArea extends CanaryPanel {
  get heading() {
    return 'Failures by area';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const latest = [...logicalRuns(doc.runs).values()].map((runs) => runs[0]);
    if (latest.length === 0)
      return { nodes: [], abstentions: ['No runs in the feed.'] };
    // A run missing shards is as blind as one without results: its failures
    // are a part of the suite's, not the suite's (#1200).
    const partial = latest.filter((r) => r.incomplete).length;
    const unlisted = latest.filter((r) => !r.incomplete && r.results === null);
    const carried = /** @type {ListedRun[]} */ (
      latest.filter((r) => !r.incomplete && r.results !== null)
    );
    const abstentions = /** @type {Array<[number, string]>} */ ([
      [unlisted.length, 'carry no per-test results in their latest run'],
      [partial, 'have a latest run missing shards'],
    ])
      .filter(([n]) => n > 0)
      .map(
        ([n, why]) =>
          `${n} suite(s) ${why}, so their failures cannot be broken down.`,
      );
    if (carried.length === 0) return { nodes: [], abstentions };
    const quarantined = new Set(
      doc.register.map((r) => testKey(r.scope, r.file, r.title)),
    );
    const areas = tally(carried, quarantined);
    const nodes = areas.size
      ? [...tableOf(areas), ...failedTests(carried, quarantined, this.now())]
      : [
          el(
            'p',
            {},
            `No failed, quarantined or not-run tests in the latest run of ${carried.length} suite(s).`,
          ),
        ];
    return { nodes, abstentions };
  }
}
