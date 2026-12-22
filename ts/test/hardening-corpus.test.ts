/**
 * The ADR 0051 hostile-input corpus against the ts/src neutralisers (#1906).
 *
 * The corpus lives with the skills (agents/skills/test/fixtures/), which run
 * it against the shared skill module; ts/src cannot import skill code, so it
 * is read here by a repo-root path, as manhunter-ledger-cause-parity does.
 * Each ts helper keeps its own output style (HTML entities, code spans), so
 * this side checks the row's PROPERTY, not the skill module's exact bytes.
 *
 * The ts port of the policy, src/core/hardening/ (#1966), is held to more:
 * the row's exact `expect` bytes, the same assertion the skills side makes of
 * agents/skills/lib/hardening/, so the two copies cannot drift apart.
 *
 * A class a helper still lets through is an expected failure (`it.fails`),
 * named in GAPS with the issue that will close it. When that fix lands the
 * `it.fails` starts failing, which forces GAPS to be updated: a gap can't
 * close silently, and one that reopens fails as an ordinary test.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildPack } from '../src/analysis/evidence/pack.js';
import { plain, renderMarkdown } from '../src/analysis/evidence/render.js';
import type { Scope } from '../src/analysis/evidence/types.js';
import { skippedSuffix } from '../src/core/gate-result.js';
import {
  md,
  plain as plainText,
  visible,
} from '../src/core/hardening/index.js';
import { mdCode, mdReason } from '../src/guardian/mutation-text.js';
import { escapeControls } from '../src/guardian/pr-check.js';

type Row = {
  id: string;
  group: 'terminal' | 'markdown';
  input: string;
  expect: Record<string, string>;
  forbid?: string;
  forbidFlags?: string;
};

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORPUS = join(
  REPO_ROOT,
  'agents/skills/test/fixtures/hardening-corpus.json',
);
const corpus = JSON.parse(readFileSync(CORPUS, 'utf8')) as {
  terminalForbid: string;
  rows: Row[];
};
const TERMINAL = new RegExp(corpus.terminalForbid, 'u');

const SCOPE: Scope = {
  since: '2026-01-01T00:00:00.000Z',
  until: '2026-06-15T12:00:00.000Z',
  root: '/repo',
  out: '/repo/out',
  at: '2026-06-15T12:00:00.000Z',
  commit: null,
};

/** render.ts `md` is module-private, so it is reached through a table cell. */
function evidenceMd(input: string): string {
  const row = { id: 'ctl-x', framework: 'F', reference: 'R', sources: [] };
  const pack = buildPack([], SCOPE, [{ ...row, supports: input }]);
  const line = renderMarkdown(pack)
    .split('\n')
    .find((l) => l.startsWith('| ctl-x |'));
  if (line === undefined) throw new Error('control row not rendered');
  return line;
}

type Helper = { kind: 'plain' | 'md'; run: (input: string) => string };

const HELPERS: Record<string, Helper> = {
  'core/hardening plain': { kind: 'plain', run: (s) => plainText(s) },
  'core/hardening md': { kind: 'md', run: (s) => md(s) },
  'core/hardening visible': { kind: 'plain', run: (s) => visible(s) },
  'evidence/render.ts plain': { kind: 'plain', run: (s) => plain(s) },
  'evidence/render.ts md': { kind: 'md', run: evidenceMd },
  'guardian/pr-check.ts escapeControls': {
    kind: 'plain',
    run: escapeControls,
  },
  'guardian/mutation-text.ts mdCode': { kind: 'md', run: mdCode },
  'guardian/mutation-text.ts mdReason': { kind: 'md', run: mdReason },
  'core/gate-result.ts skippedSuffix': {
    kind: 'plain',
    run: (s) => skippedSuffix([{ name: s, reason: 'skipGlobs' }]),
  },
};

const CF = ['alm', 'zw', 'wj', 'bom', 'shy', 'mvs', 'tags'];
const BIDI = ['bidi-ovr', 'bidi-iso', 'lrm'];
const ESC = ['esc-csi', 'osc8', 'esc2', 'c0', 'del'];

// Every helper x class this suite expects to fail today, with its fix. When a
// fix lands, its `it.fails` rows start failing: delete them here.
// #1993 closed the evidence render.ts and gate-result.ts rows (#1966).
const GAPS: Record<string, { issue: string; rows: string[] }> = {
  // #1956: C0 only; feeds guardian stdout, ::notice, summary and sticky.
  'guardian/pr-check.ts escapeControls': {
    issue: '#1956',
    rows: ['c1', 'lsps', ...BIDI, ...CF],
  },
  // #1956: a code span makes Markdown inert, but not controls inside it.
  'guardian/mutation-text.ts mdCode': {
    issue: '#1956',
    rows: [...ESC, 'c1', 'lsps', ...BIDI, ...CF],
  },
  // #1956: as mdCode, but its \s fold already flattens U+2028/9 and U+FEFF.
  'guardian/mutation-text.ts mdReason': {
    issue: '#1956',
    rows: [...ESC, 'c1', ...BIDI, ...CF.filter((r) => r !== 'bom')],
  },
};

/** A value inside one code span is inert Markdown: GitHub links nothing in it. */
function isCodeSpan(out: string): boolean {
  const m = /^(`+)([\s\S]*)\1$/.exec(out);
  return m !== null && !m[2]!.includes(m[1]!);
}

function meetsProperty(helper: Helper, row: Row, out: string): boolean {
  if (TERMINAL.test(out)) return false;
  if (row.group !== 'markdown') return true;
  if (helper.kind === 'md' && isCodeSpan(out)) return true;
  const forbid = new RegExp(row.forbid!, `u${row.forbidFlags ?? ''}`);
  return !forbid.test(out);
}

const rowsFor = (kind: Helper['kind']) =>
  corpus.rows.filter(
    (r) => r.group === 'terminal' || (kind === 'md' && r.group === 'markdown'),
  );

const PORT: Record<string, (value: string) => string> = {
  plain: (v) => plainText(v),
  md: (v) => md(v),
  visible: (v) => visible(v),
};

describe('hardening corpus: the ts port matches the skill module byte for byte', () => {
  const cases = corpus.rows.flatMap((row) =>
    Object.entries(row.expect).map(([fn, want]) => [row.id, fn, row, want]),
  ) as Array<[string, string, Row, string]>;

  it('checks every row of every function the corpus records', () => {
    expect(cases.length).toBe(18 * 3 + 6 * 2);
  });

  it.each(cases)('%s via %s', (_id, fn, row, want) => {
    expect(PORT[fn]!(row.input)).toBe(want);
  });

  // #1993: the two helpers that adopt the policy give `plain`'s bytes too.
  it.each(corpus.rows.map((r) => [r.id, r] as const))(
    '%s via evidence plain and skippedSuffix',
    (_id, row) => {
      const want = row.expect['plain']!;
      expect(plain(row.input)).toBe(want);
      const skip = [{ name: row.input, reason: row.input }];
      expect(skippedSuffix(skip)).toBe(` (1 skipped: ${want} [${want}])`);
    },
  );
});

describe('hardening corpus: read from the skills side', () => {
  it('has the 18 terminal and 6 Markdown classes', () => {
    const count = (g: Row['group']) =>
      corpus.rows.filter((r) => r.group === g).length;
    expect([count('terminal'), count('markdown')]).toEqual([18, 6]);
  });

  it('names only real rows and helpers in GAPS', () => {
    const ids = new Set(corpus.rows.map((r) => r.id));
    for (const [name, gap] of Object.entries(GAPS)) {
      expect(HELPERS[name]).toBeDefined();
      for (const id of gap.rows) expect(ids.has(id)).toBe(true);
    }
  });
});

for (const [name, helper] of Object.entries(HELPERS)) {
  describe(`hardening corpus: ${name}`, () => {
    const gaps = new Set(GAPS[name]?.rows ?? []);
    for (const row of rowsFor(helper.kind)) {
      // A known gap is `it.fails`: it passes while the helper still fails.
      const test = gaps.has(row.id) ? it.fails : it;
      const label = gaps.has(row.id)
        ? `${row.id} (known gap, ${GAPS[name]!.issue})`
        : row.id;
      test(label, () => {
        expect(meetsProperty(helper, row, helper.run(row.input))).toBe(true);
      });
    }
  });
}
