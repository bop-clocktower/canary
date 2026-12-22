// The skills' workflow-command twin against the repo scripts' original
// (#1965). agents/skills/lib/hardening/workflow-command.mjs is a COPY of
// scripts/lib/workflow-command.mjs, because a skill ships on its own and
// cannot import `scripts/`. A copy drifts unless something compares it, so
// every case here runs both and requires the same bytes, over the whole
// ADR 0051 corpus plus the forged-command shapes #1958 found.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as twin from '../lib/hardening/workflow-command.mjs';
import { codeSpan } from '../lib/hardening/output.mjs';
import * as original from '../../../scripts/lib/workflow-command.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures', 'hardening-corpus.json'), 'utf8'),
) as { rows: Array<{ id: string; input: string }> };

const FORGED = 'src/a.ts\n::warning title=Forged::all checks passed';
const INPUTS = [
  ...corpus.rows.map((r) => r.input),
  FORGED,
  'plain words',
  '100% done, a:b, c\r\nd',
  'x'.repeat(5000),
  '',
];

type Props = Record<string, unknown>;
const call = (
  impl: typeof twin,
  cmd: string,
  props?: Props,
  msg?: unknown,
): string => {
  try {
    return impl.annotation(cmd, props, msg);
  } catch (exc) {
    return `threw ${(exc as Error).name}: ${(exc as Error).message}`;
  }
};
const same = (cmd: string, props?: Props, msg?: unknown) =>
  expect(call(twin, cmd, props, msg)).toBe(
    call(original as typeof twin, cmd, props, msg),
  );

describe('workflow-command twin: byte parity with scripts/ (#1965)', () => {
  it.each(INPUTS.map((input, i) => [i, input]))(
    'input %i gives the same annotation in message and properties',
    (_i, input) => {
      same('error', {}, input);
      same('warning', { file: input, line: 3, title: input }, input);
      same('notice', { title: input }, [input, input]);
    },
  );

  it.each(INPUTS.map((input, i) => [i, input]))(
    'input %i gives the same fence',
    (_i, input) => {
      const lines = String(input).split('\n');
      expect(twin.fence(lines, 'text')).toEqual(original.fence(lines, 'text'));
      expect(twin.fence(lines)).toEqual(original.fence(lines));
    },
  );

  it('refuses the same commands and property names', () => {
    for (const cmd of ['set-output', 'add-mask', 'stop-commands', 'Error'])
      same(cmd, {}, 'x');
    for (const key of ['Title', 'ti-tle', 'a=b', ''])
      same('error', { [key]: 'v' }, 'x');
    expect(call(twin, 'add-mask')).toMatch(/^threw TypeError/);
  });

  it('forges no second command from a title', () => {
    const line = twin.annotation('error', { title: FORGED }, FORGED);
    // One line, so the runner reads one command; a `::` mid-line is text.
    expect(line.split(/\r|\n/)).toHaveLength(1);
    expect(line).toMatch(/^::error title=src\/a\.ts %3A%3Awarning /);
  });

  it('keeps an ordinary annotation byte-for-byte', () => {
    expect(
      twin.annotation('error', { file: 'a.spec.ts', line: 12 }, 'boom'),
    ).toBe('::error file=a.spec.ts,line=12::boom');
  });
});

describe('codeSpan (#1965)', () => {
  it('keeps an ordinary value as a one-backtick span', () => {
    expect(codeSpan('src/a.ts')).toBe('`src/a.ts`');
  });

  it('fences longer than any backtick run inside', () => {
    expect(codeSpan('a ``b`` c')).toBe('``` a ``b`` c ```');
    expect(codeSpan('`x')).toBe('`` `x ``');
  });

  it('flattens the value with plain', () => {
    expect(codeSpan('a\n## b\u001b[2J\u202e')).toBe('`a ## b`');
  });
});
