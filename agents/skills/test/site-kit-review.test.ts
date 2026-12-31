// @vitest-environment happy-dom
// Regressions for the phase 3a ship-gate review (#1151). Each case is a
// failure scenario a reviewer reproduced against the first cut of the kit:
// a partial (re-run or lost) shard set read as a whole passing run, a
// pattern-valid but impossible timestamp that sorted first and crashed one
// panel into blanking all six, interrupted tests counted as failures, clock
// skew rendered as a negative age, a live region re-inserted on each render,
// and panels added after the load that never got the feed.
import { describe, expect, it, vi, onTestFinished } from 'vitest';
import { CanaryPanel, el, pageFeed } from '../lib/site-kit/panel.js';
import {
  formatMeasure,
  isDark,
  logicalRuns,
  passCounts,
  suiteKey,
  timeProblem,
} from '../lib/site-kit/model.js';
import { Suites } from '../lib/site-kit/panels/suites.js';
import { loadFeed } from '../lib/site-kit/canary-site.js';
import {
  DAY,
  iso,
  live,
  mount,
  NOW,
  runRecord,
  SCOPE,
  siteFeed,
} from './site-kit-helpers.js';

type Run = ReturnType<typeof runRecord>;
const shard = (id: string, index: number, total: number, over = {}) =>
  runRecord({
    id: `${id}-s${index}of${total}`,
    shard: { index, total },
    ...over,
  });
/** A record whose finish matches the timestamp pattern but is no real date. */
const undated = (over = {}): Run => {
  const r = runRecord(over);
  r.run.finished_at = '2026-13-01T00:00:00Z';
  return r;
};
const states = (root: ShadowRoot) =>
  [...root.querySelectorAll('li[data-state]')].map((li) =>
    li.getAttribute('data-state'),
  );
const latestOf = (runs: Run[]) =>
  logicalRuns(runs).get(suiteKey(SCOPE, 'ts-engine'))![0];

describe('a run missing shards is incomplete, never passing (#1200)', () => {
  it('marks a re-run of only the failed shard incomplete', () => {
    const run = latestOf([shard('123-2', 2, 3)]);
    expect(run.incomplete).toBe(true);
    expect(run.shards).toEqual({ reported: 1, total: 3 });
  });

  it('a full shard set is complete', () => {
    const run = latestOf([1, 2, 3].map((i) => shard('r', i, 3)));
    expect(run.incomplete).toBe(false);
  });

  // How a page shows such a run: site-kit-suites and site-kit-verdict tests.
});

describe('an impossible timestamp is never a recent run', () => {
  it('ranks an undated run below every dated run, so it never poses as the newest', () => {
    const runs = [
      undated({ id: 'bad' }),
      runRecord({ id: 'good', status: 'failed' }),
    ];
    expect(latestOf(runs).id).toBe('good');
  });

  it('is dark, and names the problem', () => {
    expect(isDark(NaN, NOW)).toBe(true);
    expect(timeProblem(NaN, NOW)).toBe('undated');
    expect(timeProblem(NOW + 2 * DAY, NOW)).toBe('future');
    expect(timeProblem(NOW - DAY, NOW)).toBeNull();
  });

  it('shows the dated failing run, not a false pass', () => {
    const runs = [
      undated({ id: 'bad' }),
      runRecord({ id: 'good', status: 'failed' }),
    ];
    expect(states(mount(Suites, siteFeed({ runs })))).toEqual(['failing']);
  });

  it('says so when no run is dated, or one is dated days ahead', () => {
    const ahead = runRecord({ finished: iso(NOW + 3 * DAY) });
    expect(
      [undated(), ahead].map((r) =>
        states(mount(Suites, siteFeed({ runs: [r] }))),
      ),
    ).toEqual([['undated'], ['future']]);
  });
});

describe('interrupted tests did not run', () => {
  it('are left out of the pass-rate denominator, and announced', () => {
    const totals = {
      passed: 100,
      failed: 0,
      flaky: 0,
      skipped: 0,
      timed_out: 0,
      interrupted: 900,
      total: 1000,
    };
    expect(passCounts(totals)).toEqual({ numerator: 100, denominator: 100 });
  });
});

describe('ratios never round up to 100%', () => {
  it('keeps 1 - 1e-13 below 100%', () => {
    expect(formatMeasure(1 - 1e-13, 'ratio')).toBe('99.9%');
  });
});

class Thrower extends CanaryPanel {
  get heading() {
    return 'Thrower';
  }
  build(): never {
    throw new RangeError('Invalid time value');
  }
}

describe('panel base', () => {
  it('a panel whose build throws refuses only itself, with the reason', () => {
    const root = mount(Thrower, siteFeed());
    expect(live(root)).toBe(
      'This panel could not render the feed: Invalid time value',
    );
    expect(root.querySelector('h2')!.textContent).toBe('Thrower');
  });

  it('never removes the live region across renders', () => {
    const root = mount(Suites, siteFeed({ runs: [runRecord()] }));
    const region = root.querySelector('[role="status"]')!;
    const seen = new MutationObserver(() => {});
    seen.observe(root, { childList: true, subtree: true });
    (root.host as HTMLElement & { feed: unknown }).feed = siteFeed();
    const removed = seen.takeRecords().flatMap((m) => [...m.removedNodes]);
    seen.disconnect();
    expect(removed).not.toContain(region);
    expect(region.isConnected).toBe(true);
  });

  it('el() still builds a plain element', () => {
    expect(el('p', {}, 'x').outerHTML).toBe('<p>x</p>');
  });
});

describe('a panel added after the feed loaded', () => {
  it('adopts the loaded feed', async () => {
    document.head.innerHTML = '<meta name="canary-feed" content="site.json">';
    // The panel reads the clock itself here, so the clock is frozen.
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const doc = siteFeed({ runs: [runRecord()] });
    await loadFeed(
      document,
      vi.fn(async () => ({ ok: true, status: 200, json: async () => doc })),
    );
    const late = document.createElement('canary-suites') as HTMLElement & {
      feed: unknown;
    };
    document.body.append(late);
    expect(late.feed).toBe(doc);
    expect(late.shadowRoot!.querySelector('.counts .state')!.textContent).toBe(
      'Passed',
    );
  });

  it('adopts the refusal too, rather than "No feed loaded yet."', async () => {
    document.head.innerHTML = '<meta name="canary-feed" content="site.json">';
    await loadFeed(
      document,
      vi.fn(async () => ({ ok: false, status: 500, json: async () => null })),
    );
    const late = document.createElement('canary-flaky-skipped');
    document.body.append(late);
    expect(live(late.shadowRoot!)).toContain('HTTP 500');
    pageFeed.doc = null;
    pageFeed.problem = null;
  });
});
