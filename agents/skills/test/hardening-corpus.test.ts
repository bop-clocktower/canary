// The ADR 0051 conformance corpus against the shared skill hardening module
// (#1906). Every row must give the exact output the corpus records AND meet the
// row's property, the same property ts/test/hardening-corpus.test.ts holds the
// ts/src helpers to. A class added to the corpus runs here and there the same
// day.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { md, plain } from '../lib/hardening/text.mjs';
import { visible } from '../lib/hardening/visible.mjs';

type Row = {
  id: string;
  group: 'terminal' | 'markdown';
  input: string;
  expect: Record<string, string>;
  forbid?: string;
  forbidFlags?: string;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures', 'hardening-corpus.json'), 'utf8'),
) as { terminalForbid: string; rows: Row[] };

const FNS: Record<string, (value: string) => string> = {
  plain: (v) => plain(v),
  md: (v) => md(v),
  visible: (v) => visible(v),
};

const TERMINAL = new RegExp(corpus.terminalForbid, 'u');
const rowForbid = (row: Row) =>
  row.forbid ? new RegExp(row.forbid, `u${row.forbidFlags ?? ''}`) : null;

// Which functions a row's own property applies to: plain neutralises no
// Markdown on purpose.
const PROPERTY_FNS: Record<Row['group'], string[]> = {
  terminal: ['plain', 'md', 'visible'],
  markdown: ['md'],
};

const cases = corpus.rows.flatMap((row) =>
  Object.entries(row.expect).map(([fn, want]) => ({ row, fn, want })),
);

describe('hardening corpus: shape (#1906)', () => {
  it('holds the audit classes, one row each', () => {
    const groups = corpus.rows.map((r) => r.group);
    expect(groups.filter((g) => g === 'terminal')).toHaveLength(30);
    expect(groups.filter((g) => g === 'markdown')).toHaveLength(6);
    expect(new Set(corpus.rows.map((r) => r.id)).size).toBe(corpus.rows.length);
  });

  it('plants the class it names: every terminal input fails the property', () => {
    const terminal = corpus.rows.filter((r) => r.group === 'terminal');
    for (const row of terminal) expect(TERMINAL.test(row.input)).toBe(true);
  });

  it('plants the class it names: every other input fails its own property', () => {
    const others = corpus.rows.filter((r) => r.group !== 'terminal');
    for (const row of others)
      expect(rowForbid(row)?.test(row.input)).toBe(true);
  });
});

describe('hardening corpus: exact output of the shared module', () => {
  it.each(cases.map((c) => [c.row.id, c.fn, c]))(
    '%s via %s',
    (_id, _fn, { row, fn, want }) => {
      expect(FNS[fn](row.input)).toBe(want);
    },
  );
});

describe('hardening corpus: properties the ts side is held to as well', () => {
  const props = corpus.rows.flatMap((row) =>
    PROPERTY_FNS[row.group].map((fn) => ({ row, fn })),
  );

  it.each(props.map((p) => [p.row.id, p.fn, p]))(
    '%s via %s leaves no raw control or format character',
    (_id, _fn, { row, fn }) => {
      expect(FNS[fn](row.input)).not.toMatch(TERMINAL);
    },
  );

  it.each(props.filter((p) => p.row.forbid).map((p) => [p.row.id, p.fn, p]))(
    '%s via %s meets the row property',
    (_id, _fn, { row, fn }) => {
      expect(FNS[fn](row.input)).not.toMatch(rowForbid(row) as RegExp);
    },
  );
});
