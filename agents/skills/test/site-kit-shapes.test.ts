// @vitest-environment happy-dom
// Every panel in the kit's registry, against every project shape (#1151,
// criteria 25 and 26, ADR 0053). Panels come from the registry and shapes from
// the shapes module, so adding either is covered without editing this file.
import { describe, expect, it } from 'vitest';
import { SHAPE_NAMES, projectShape } from '../lib/contracts/shapes/index.mjs';
import { PANELS } from '../lib/site-kit/canary-site.js';
import { CanaryPanel, el } from '../lib/site-kit/panel.js';
import { live, mount, NOW } from './site-kit-helpers.js';

const feedOf = (name: string) => projectShape(name, { now: NOW }).site;
const body = (root: ShadowRoot) =>
  root.querySelector('[part="body"]')?.textContent?.trim() ?? '';
const textOf = (root: ShadowRoot) => `${body(root)} ${live(root)}`;

/** Text only a missing value formatted as if it were there can produce. */
const FROM_NOTHING =
  /\b(NaN|undefined|null|Infinity)\b|Invalid Date|\[object|\b0\/0\b|\b0 of 0\b/;

/** What is wrong with one panel on one shape, or null. */
function problem(cls: CustomElementConstructor, name: string): string | null {
  const root = mount(cls, feedOf(name));
  const text = textOf(root);
  if (text.trim() === '') return 'rendered neither content nor a reason';
  if (text.includes('could not render')) return `threw: ${live(root)}`;
  const made = text.match(FROM_NOTHING);
  if (made) return `shows ${JSON.stringify(made[0])} for a missing value`;
  // With no run there is no rate and no test count to show.
  const rate =
    name === 'empty' ? text.match(/\d+(\.\d+)?%|\b\d+\/\d+\b/) : null;
  if (rate) return `shows ${JSON.stringify(rate[0])} over zero runs`;
  const other = SHAPE_NAMES.find(
    (n) => n !== name && new RegExp(`shape-${n}\\b(?!-)`).test(text),
  );
  return other ? `names another project, ${other}` : null;
}

/** "<panel> on <shape>: what" for every pair that is wrong. */
const problems = (panels: Record<string, CustomElementConstructor>) =>
  Object.entries(panels).flatMap(([tag, cls]) =>
    SHAPE_NAMES.flatMap((name) => {
      const what = problem(cls, name);
      return what ? [`<${tag}> on ${name}: ${what}`] : [];
    }),
  );

describe('every panel × every project shape (criterion 25)', () => {
  it('covers the whole registry (zero pairs would prove nothing)', () => {
    expect(Object.keys(PANELS).length).toBeGreaterThanOrEqual(8);
    expect(SHAPE_NAMES.length).toBe(7);
  });

  it.each(Object.entries(PANELS))('<%s>', (tag, cls) => {
    expect(problems({ [tag]: cls })).toEqual([]);
  });

  // The check itself is tested: each planted panel must be named.
  const plant = (build: (doc: any) => unknown) =>
    problems({
      'planted-panel': class extends CanaryPanel {
        build(doc: any) {
          const out = build(doc);
          return {
            nodes: out === '' ? [] : [el('p', {}, String(out))],
            abstentions: [],
          };
        }
      },
    });

  it('names a panel that renders nothing for one shape, and the shape', () => {
    expect(
      plant((doc) => (doc.scopes[0].id === 'shape-junit' ? '' : 'ok')),
    ).toEqual([
      '<planted-panel> on junit: rendered neither content nor a reason',
    ]);
  });

  it.each([
    ['throws', (d: any) => d.features.length, /threw/],
    ['prints an absent value', (d: any) => d.runs[0]?.run.level, /undefined/],
    ['divides by nothing', (d: any) => `${d.runs.length}/0 ${0 / 0}`, /NaN/],
    ['is built for one project', () => 'shape-full', /names another project/],
  ])('catches a panel that %s', (_what, build, message) => {
    expect(plant(build).join('\n')).toMatch(message);
  });
});

/**
 * FROM_NOTHING cannot see a missing value turned into a plain 0, so for each
 * input a project may lack, the panels about it must read differently when it
 * was not read and when it was read and is empty.
 */
describe('not read and empty never look the same', () => {
  const drop = (source: string) => (doc: any) => ({
    ...doc,
    assessments: doc.assessments.filter((a: any) => a.source !== source),
  });
  const measuredZero = (doc: any) => ({
    ...doc,
    assessments: doc.assessments.map((a: any) =>
      a.source === 'canary.ci-ready'
        ? { ...a, status: 'healthy', value: 0, unit: 'ratio', reason: null }
        : a,
    ),
  });
  const noFlakes = (doc: any) => ({
    ...doc,
    runs: doc.runs.map((r: any) => ({ ...r, results: null })),
  });
  it.each([
    [
      'ledger',
      drop('canary.katana'),
      ['flaky-skipped', 'attention', 'reporting'],
    ],
    ['measures', measuredZero, ['pillars', 'reporting']],
    ['test results', noFlakes, ['flaky-skipped', 'attention']],
  ])('%s', (_what, change, names) => {
    const doc = feedOf('sparse');
    for (const n of names) {
      const cls = (PANELS as Record<string, CustomElementConstructor>)[
        `canary-${n}`
      ];
      expect(textOf(mount(cls, change(doc))), n).not.toBe(
        textOf(mount(cls, doc)),
      );
    }
  });
});

/** The feed with its scope renamed, everywhere a scope object appears. */
const renamed = (doc: any, from: string, to: string) =>
  JSON.parse(JSON.stringify(doc), (key, value) =>
    key === 'id' && value === from ? to : value,
  );

describe('renaming a project changes its label and nothing else (criterion 26)', () => {
  const html = (root: ShadowRoot) => root.innerHTML;
  it.each(Object.entries(PANELS))('<%s>', (_tag, cls) => {
    for (const name of SHAPE_NAMES) {
      const feed = feedOf(name);
      const from = feed.scopes[0].id;
      const after = html(mount(cls, renamed(feed, from, 'renamed-project')));
      expect(after, name).toBe(
        html(mount(cls, feed)).replaceAll(from, 'renamed-project'),
      );
    }
  });
});
