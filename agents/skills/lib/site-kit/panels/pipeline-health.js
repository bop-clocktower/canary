// <canary-pipeline-health> -- per suite: passing / failing / cancelled / dark /
// never reported (#1151 phase 3, criterion 10).
//
// "Never reported" needs a declared denominator (D12): with `suites: null`
// the panel says nothing is declared rather than guessing which suites are
// missing. Dark wins over any status: a green run from two weeks ago is not
// evidence the suite is green now.

import { CanaryPanel, againstNode, el } from '../panel.js';
import { ABSENT, ago, passCounts, rateProblem, scopeLabel } from '../model.js';
import { provenState, suitesOf, suitesPassing } from '../suites.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { LogicalRun, SuiteRow } from '../../site-kit.types.d.mts' */

export class PipelineHealth extends CanaryPanel {
  get heading() {
    return 'Pipeline health';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const abstentions =
      doc.suites === null
        ? [
            'No expected suites are declared, so a suite that never reported cannot be shown.',
          ]
        : [];
    const suites = suitesOf(doc);
    if (suites.length === 0)
      return {
        nodes: [],
        abstentions: [...abstentions, 'No suite has reported a run.'],
      };
    const now = this.now();
    const counted = suitesPassing(doc, now);
    // The panel's own abstention already says why there is no line.
    const summary =
      counted.value === ABSENT
        ? null
        : el(
            'p',
            {
              class: 'summary',
              'data-state': /** @type {string} */ (counted.state),
            },
            `${counted.value} suite(s) passing`,
          );
    return {
      nodes: /** @type {Node[]} */ (
        [
          summary,
          el('ul', { class: 'cards' }, ...suites.map((s) => card(s, now))),
        ].filter(Boolean)
      ),
      abstentions,
    };
  }

  get bodyClass() {
    return '';
  }
}

/** Oldest to newest, so the strip reads left to right like a timeline. */
const STRIP = 10;

/**
 * @param {SuiteRow} s
 * @param {number} now
 */
function card(s, now) {
  const { runs, latest } = s;
  const { state, text } = provenState(latest, now);
  const last = latest
    ? `last run ${ago(latest.finished, now)} · ${counts(latest)}`
    : 'no run in the feed';
  const shown = runs.slice(0, STRIP).reverse();
  const ticks = shown.map((r) =>
    el('span', {
      'data-state': r.incomplete ? 'incomplete' : r.status,
      title: `${r.id}: ${r.status}`,
    }),
  );
  return el(
    'li',
    { 'data-state': state, class: 'card' },
    el(
      'div',
      { class: 'row' },
      el(
        'span',
        { class: 'name' },
        el('span', { class: 'muted' }, `${scopeLabel(s.scope)} · `),
        s.suite,
      ),
      el('strong', { class: 'pill' }, text),
    ),
    el('div', { class: 'muted num' }, last),
    latest ? againstNode(latest) : null,
    ticks.length
      ? el(
          'div',
          { class: 'strip', role: 'img', 'aria-label': stripLabel(shown) },
          ...ticks,
        )
      : null,
  );
}

/**
 * "40/40 passed", or "— (why)" when the run has no rate to give.
 * @param {LogicalRun} run
 */
function counts(run) {
  const problem = rateProblem(run);
  if (problem) return `${ABSENT} (${problem})`;
  const { numerator, denominator } = passCounts(run.totals);
  return `${numerator}/${denominator} passed`;
}

/**
 * The strip in words: colour and a tooltip reach only some readers.
 * @param {LogicalRun[]} runs
 */
function stripLabel(runs) {
  /** @type {Map<string, number>} */
  const tally = new Map();
  for (const r of runs) {
    const s = r.incomplete ? 'incomplete' : r.status;
    tally.set(s, (tally.get(s) ?? 0) + 1);
  }
  const parts = ['passed', 'failed', 'cancelled', 'incomplete']
    .filter((s) => tally.has(s))
    .map((s) => `${tally.get(s)} ${s}`)
    .join(', ');
  return `last ${runs.length} runs: ${parts}`;
}
