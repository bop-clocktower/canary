// @vitest-environment happy-dom
// The picker page: one card per site, and the standard side by side (#1151).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectShape } from '../lib/contracts/shapes/index.mjs';
import { Reporting } from '../lib/site-kit/panels/reporting.js';
import { loadSites, Sites, Standards } from '../lib/site-kit/picker.js';
import { hasResults, trimFeed } from '../lib/site-kit/site-card.js';
import { standardItems } from '../lib/site-kit/standard.js';
import { DAY, live, mount, NOW } from './site-kit-helpers.js';

const feedOf = (name: string): any => projectShape(name, { now: NOW }).site;
const siteOf = (name: string, sample = false) => ({
  slug: name,
  title: `Shop ${name}`,
  sample,
  latest: trimFeed(feedOf(name)),
  has_results: hasResults(feedOf(name)),
  standard: standardItems(feedOf(name)),
});
const doc = (...sites: object[]) => ({ contract: 'canary.sites/1', sites });
const cardOf = (name: string, now = NOW) =>
  mount(Sites, doc(siteOf(name)) as any, now).querySelector('[data-site]')!;

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('<canary-sites>', () => {
  it('shows suites passing, the last run and the way in', () => {
    const card = cardOf('full');
    expect(card.textContent).toContain('2 of 3 suites passing');
    expect(card.textContent).toMatch(/Last run: \d+h ago/);
    expect(card.getAttribute('data-state')).toBe('failing');
    expect(card.querySelector('a')!.getAttribute('href')).toBe('full/');
    expect(card.textContent).not.toContain('Sample data');
  });

  it("judges by the reader's clock: an old build goes dark", () => {
    const card = cardOf('full', NOW + 30 * DAY);
    expect(card.textContent).toContain('0 of 3 suites passing');
    expect(card.textContent).toMatch(/units \(dark, last run 30d ago\)/);
    expect(card.getAttribute('data-state')).toBe('dark');
  });

  it('names what was not measured, and invents no denominator', () => {
    const { textContent } = cardOf('sparse');
    expect(textContent).toContain('— suites passing');
    expect(textContent).toContain(
      'Not measured: no expected suites are declared; 5 quality measure(s); the quarantine list.',
    );
  });

  it('says a declared suite never reported, and gives no last run', () => {
    const { textContent } = cardOf('empty');
    expect(textContent).toContain('Last run: —');
    expect(textContent).toContain('(never reported)');
  });

  // The card is all a reader of the front page sees, so it must never look
  // better than the site behind it.
  const cardFor = (feed: any, now = NOW) =>
    mount(
      Sites,
      doc({
        ...siteOf('full'),
        latest: trimFeed(feed),
        has_results: hasResults(feed),
      }) as any,
      now,
    ).querySelector('[data-site]')!;
  const oneSuite = (edit: (feed: any) => void) => {
    const feed = feedOf('unit-only');
    feed.suites = feed.suites.slice(0, 1);
    feed.runs = feed.runs.filter(
      (r: any) => r.run.suite === feed.suites[0].suite,
    );
    edit(feed);
    return feed;
  };

  it('shows a failing suite even when no suites are declared', () => {
    const card = cardOf('browser-only');
    expect(card.getAttribute('data-state')).toBe('failing');
    expect(card.textContent).toContain('— suites passing');
    expect(card.textContent).toMatch(/Failing: .*webkit/);
  });

  it('is never green with no declared suites, failing or not', () => {
    expect(cardOf('sparse').getAttribute('data-state')).toBe('dark');
  });

  it('counts a run that says passed over failed tests as failing', () => {
    const feed = oneSuite((f) => {
      for (const r of f.runs) {
        r.run.status = 'passed';
        r.totals = { ...r.totals, failed: 1, passed: r.totals.passed - 1 };
      }
    });
    const card = cardFor(feed);
    expect(card.getAttribute('data-state')).toBe('failing');
    expect(card.textContent).toContain('0 of 1 suites passing');
    expect(card.textContent).toContain(`Failing: ${feed.suites[0].suite}`);
  });

  it('shows failed tests of a run that did not finish', () => {
    const feed = oneSuite((f) => {
      for (const r of f.runs) {
        r.run.status = 'cancelled';
        r.totals = { ...r.totals, failed: 1, passed: r.totals.passed - 1 };
      }
    });
    expect(cardFor(feed).getAttribute('data-state')).toBe('failing');
  });

  it('says when measures or per-test results are missing', () => {
    const feed = oneSuite((f) => {
      f.assessments = [];
      f.flaky = [];
      for (const r of f.runs) r.results = null;
    });
    const { textContent } = cardFor(feed);
    expect(textContent).toContain('quality measures');
    expect(textContent).toContain('flaky tests');
    expect(cardOf('full').textContent).not.toContain('flaky tests');
  });

  it('names the scope of a suite when the feed has more than one', () => {
    const feed = oneSuite((f) => {
      const other = structuredClone(f.runs).map((r: any) => ({
        ...r,
        scope: { ...r.scope, env: 'other' },
        run: { ...r.run, finished_at: new Date(NOW - 9 * DAY).toISOString() },
      }));
      f.runs.push(...other);
    });
    expect(cardFor(feed).textContent).toMatch(/\/other\b.*dark, last run 9d/);
  });

  it('takes the last run from the newest suite, and never from the future', () => {
    const at = (feed: any, i: number, ms: number) =>
      feed.runs
        .filter((r: any) => r.run.suite === feed.suites[i].suite)
        .forEach((r: any) => {
          r.run.finished_at = new Date(ms).toISOString();
        });
    const feed = feedOf('full');
    feed.suites.forEach((_: any, i: number) => at(feed, i, NOW - 5 * DAY));
    at(feed, 0, NOW - 3 * DAY);
    expect(cardFor(feed).textContent).toContain('Last run: 3d ago');
    at(feed, 0, NOW + 3 * DAY);
    expect(cardFor(feed).textContent).toContain('Last run: 5d ago');
  });

  it('writes a title as text, not markup', () => {
    const site = { ...siteOf('full'), title: '<img src=x>' };
    for (const El of [Sites, Standards]) {
      const root = mount(El as typeof Sites, doc(site) as any);
      expect(root.querySelector('img')).toBeNull();
      expect(root.textContent).toContain('<img src=x>');
    }
  });

  it('labels a sample site', () => {
    const root = mount(Sites, doc(siteOf('full', true)) as any);
    expect(root.querySelector('.pill')!.textContent).toBe('Sample data');
  });

  it('abstains over no sites at all', () => {
    expect(live(mount(Sites, doc() as any))).toContain('No sites were built');
    expect(live(mount(Standards, doc() as any))).toContain('No sites');
  });
});

describe('<canary-standards> (criterion 30)', () => {
  it("shows each item in the same state as that site's own panel", () => {
    const names = ['full', 'unit-only', 'sparse'];
    const root = mount(Standards, doc(...names.map((n) => siteOf(n))) as any);
    const head = [...root.querySelectorAll('thead th')];
    expect(head.map((h) => h.textContent)).toEqual([
      'Item',
      ...names.map((n) => `Shop ${n}`),
    ]);
    const column = (i: number) =>
      [...root.querySelectorAll('tbody tr')].map(
        (tr) => tr.querySelectorAll('td .pill')[i].textContent,
      );
    names.forEach((name, i) => {
      const own = mount(Reporting, feedOf(name)).querySelectorAll('.pill');
      expect(column(i), name).toEqual([...own].map((p) => p.textContent));
      expect(column(i)).toHaveLength(7);
    });
  });
});

describe('<canary-standards> reasons', () => {
  it('says why an item is only partly reported', () => {
    const site = siteOf('full');
    const standard = site.standard.map((i: any) => ({
      ...i,
      state: 'partly-reported',
      detail: '25 of 25 tests',
      why: '1 suite is missing shards.',
    }));
    const root = mount(Standards, doc({ ...site, standard }) as any);
    expect(root.querySelector('td')!.textContent).toContain(
      '25 of 25 tests1 suite is missing shards.',
    );
  });
});

describe('loadSites', () => {
  const load = async (res: object) => {
    document.head.innerHTML = '<meta name="canary-sites" content="sites.json">';
    document.body.innerHTML =
      '<canary-sites></canary-sites><canary-standards></canary-standards>';
    await loadSites(document, vi.fn(async () => res) as any);
    return [...document.body.children].map((c) => c.shadowRoot!);
  };

  it('fills both elements', async () => {
    const json = async () => doc(siteOf('full'));
    const roots = await load({ ok: true, status: 200, json });
    expect(roots[0].querySelectorAll('[data-site]')).toHaveLength(1);
    expect(roots[1].querySelectorAll('tbody tr')).toHaveLength(7);
  });

  it.each([
    ['a missing file', { ok: false, status: 404 }, 'HTTP 404'],
    [
      'another contract',
      { ok: true, status: 200, json: async () => ({ contract: 'x' }) },
      'not canary.sites/1',
    ],
  ])('says so on both for %s', async (_what, res, why) => {
    for (const root of await load(res)) expect(live(root)).toContain(why);
  });
});
