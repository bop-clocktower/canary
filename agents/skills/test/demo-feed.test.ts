// The showcase's demo feed (#1151, criteria 19 and 20).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../../scripts/demo-feed.mjs';
import { demoFeed } from '../../../scripts/lib/demo-shop.mjs';
import { validateText } from '../lib/contracts/document.mjs';
import { stateOf, suitesOf } from '../lib/site-kit/suites.js';
import { standardItems } from '../lib/site-kit/standard.js';
import { attentionOf } from '../lib/site-kit/attention.js';

const NOW = Date.parse('2026-12-19T06:00:00Z');
const doc: any = demoFeed(NOW);
const latest = suitesOf(doc);
const states = Object.fromEntries(
  latest.map((s: any) => [s.suite, stateOf(s.latest, NOW).state]),
);
const results = latest.flatMap((s: any) => s.latest?.carried ?? []);

const dirs: string[] = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-feed-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true });
});

describe('the demo feed (criterion 19)', () => {
  it('is valid, says it is a sample, and has its own scope', () => {
    const v = validateText(JSON.stringify(doc), { layer: 'site' });
    expect(v.errors).toEqual([]);
    expect(doc.sample).toBe(true);
    expect(doc.scopes).toEqual([{ id: 'demo', env: 'showcase' }]);
  });

  it('has a suite in every state, and only one of them dark', () => {
    expect(states).toEqual({
      pricing: 'passing',
      orders: 'failing',
      partners: 'passing',
      browser: 'passing',
      phones: 'incomplete',
      photos: 'cancelled',
      load: 'dark',
      accessibility: 'never-reported',
    });
  });

  it('has four levels that count, and 30 runs of every suite that ran', () => {
    const counted = latest.filter((s: any) =>
      ['passing', 'failing'].includes(states[s.suite]),
    );
    expect(new Set(counted.map((s: any) => s.level)).size).toBe(4);
    for (const s of latest)
      expect(s.runs.length, s.suite).toBe(s.suite === 'accessibility' ? 0 : 30);
  });

  it('shows every label a run can have, and one nobody labelled', () => {
    const labels = latest.flatMap((s: any) => s.latest?.ranAgainst ?? []);
    expect(new Set(labels)).toEqual(
      new Set(['live', 'fake-backend', 'mocked', 'unknown']),
    );
  });

  it('has the failure, flake, gap, tags and measures a panel can show', () => {
    const failed = results.filter((r: any) => r.status === 'failed');
    expect(failed[0].error.message).toContain('discount was taken twice');
    expect(results.some((r: any) => r.status === 'flaky')).toBe(true);
    expect(doc.flaky.length).toBeGreaterThan(0);
    const used = new Set(results.flatMap((r: any) => r.features ?? []));
    const untested = doc.features.filter((f: any) => !used.has(f.slug));
    expect(untested.map((f: any) => f.slug)).toEqual(['returns']);
    expect(results.some((r: any) => r.features === undefined)).toBe(true);
    for (const { prefix } of doc.tag_groups)
      expect(
        results.some((r: any) =>
          r.tags.some((t: string) => t.startsWith(prefix)),
        ),
        prefix,
      ).toBe(true);
    expect(new Set(doc.assessments.map((a: any) => a.status))).toEqual(
      new Set(['degraded', 'healthy', 'critical', 'not-assessed']),
    );
  });

  it('has an expired and a current quarantine', () => {
    const today = new Date(NOW).toISOString().slice(0, 10);
    const expired = doc.register.map((r: any) => r.expires_on < today);
    expect(expired).toEqual([true, false]);
  });

  it('trips every attention rule', () => {
    const kinds = attentionOf(doc, NOW).items.map((i: any) => i.kind);
    expect([...new Set(kinds)]).toEqual([
      'failed',
      'critical',
      'never-reported',
      'dark',
      'partial',
      'expired',
      'degraded',
      'flaky',
    ]);
  });

  it('reports every item of the standard at least in part', () => {
    for (const { item, state } of standardItems(doc))
      expect(['reported', 'partly-reported'], item).toContain(state);
  });
});

describe('demo-feed.mjs (criterion 20)', () => {
  const build = (...args: string[]) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = path.join(tmp(), 'demo.json');
    const code = main(['--out', out, ...args]);
    return {
      code,
      err: err.mock.calls.join('\n'),
      text: fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null,
    };
  };

  it('gives the same bytes for the same --now, and other bytes for another', () => {
    const at = '2026-12-19T06:00:00Z';
    const { code, text } = build('--now', at);
    expect(code).toBe(0);
    expect(build('--now', at).text).toBe(text);
    expect(build('--now', '2026-12-20T06:00:00Z').text).not.toBe(text);
  });

  it('refuses a missing --out, a bad --now and an unknown flag', () => {
    expect(build('--now', 'soon')).toMatchObject({ code: 2, text: null });
    expect(build('--nope').code).toBe(2);
    expect(main([])).toBe(2);
  });

  // Date.parse rolls 30 February over to March, reads "5" as May 2001, and
  // reads a time without a zone in the machine's own zone.
  it.each([
    '2026-02-30T00:00:00Z',
    '2026-02-30',
    '5',
    '2026-12-19T06:00',
    '+275760-09-13T00:00:00Z',
  ])('refuses --now %s', (now) => {
    expect(build('--now', now)).toMatchObject({ code: 2, text: null });
  });

  it.each(['2028-02-29', '2026-12-19T06:00Z', '2026-12-19T06:00:00.5Z'])(
    'takes --now %s',
    (now) => expect(build('--now', now).code).toBe(0),
  );

  it('says why when it cannot write', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(main(['--out', path.join(tmp(), 'no', 'dir.json')])).toBe(1);
    expect(err.mock.calls.join()).toContain('cannot write');
  });
});
