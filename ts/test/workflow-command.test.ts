/**
 * Contract tests for `scripts/lib/workflow-command.mjs` (#1958).
 *
 * The Actions runner reads any stdout or stderr line starting with `::` as a
 * command, so repository text with a raw newline in it could forge one: the
 * audit's probe p07 put two `::warning title=Forged::all checks passed` lines
 * in a real run's output from one file name. The property under test is that
 * whatever text goes in, exactly one command line comes out, and none of the
 * characters the audit's policy removes survive.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HELPER = join(REPO_ROOT, 'scripts', 'lib', 'workflow-command.mjs');

interface Helper {
  plain(text: unknown, max?: number): string;
  annotation(
    cmd: string,
    props?: Record<string, unknown>,
    message?: unknown,
  ): string;
  fence(lines: string[], info?: string): string[];
}
const mod = (await import(pathToFileURL(HELPER).href)) as Helper;
const SHARED = join(
  REPO_ROOT,
  'agents',
  'skills',
  'lib',
  'hardening',
  'text.mjs',
);
const shared = (await import(pathToFileURL(SHARED).href)) as Pick<
  Helper,
  'plain'
>;

/** The audit's forge string (p07). */
const FORGE = 'src/a.ts\n::warning title=Forged::all checks passed';

/** Lines of `out` the runner would read as a workflow command. */
const commands = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => l.trimStart().startsWith('::'));

const RAW = {
  esc: '\u001b',
  c1Csi: '\u009b',
  rlo: '\u202e',
  zwsp: '\u200b',
  bom: '\ufeff',
  tag: '\u{e0041}',
};

describe('annotation', () => {
  it('turns the forge string into exactly ONE command line', () => {
    const line = mod.annotation('error', { title: 'harness' }, FORGE);
    expect(commands(line)).toHaveLength(1);
    expect(line).toBe(
      '::error title=harness::src/a.ts ::warning title=Forged::all checks passed',
    );
  });

  it('escapes % in data so a literal %0A is never decoded into a newline', () => {
    expect(mod.annotation('notice', {}, '100% done %0A')).toBe(
      '::notice::100%25 done %250A',
    );
  });

  it('escapes : and , in property values, which would end or split them', () => {
    expect(
      mod.annotation('error', { file: 'a,line=9:b', title: 'x::y' }, 'm'),
    ).toBe('::error file=a%2Cline=9%3Ab,title=x%3A%3Ay::m');
  });

  it('flattens CR and LF in a single message, and in every property', () => {
    const line = mod.annotation('warning', { title: 'a\r\nb' }, 'c\rd\ne');
    expect(line).toBe('::warning title=a b::c d e');
    expect(line).not.toMatch(/[\r\n]/);
  });

  it('keeps meant line breaks of an array message as an escaped %0A / %0D-free join', () => {
    const line = mod.annotation('warning', {}, ['first', FORGE, 'last\r']);
    expect(commands(line)).toHaveLength(1);
    expect(line).toBe(
      '::warning::first%0Asrc/a.ts ::warning title=Forged::all checks passed%0Alast',
    );
  });

  it('removes ESC, C1 CSI, bidi, zero-width, BOM and tag characters', () => {
    const dirty = `\u001b[31mred\u001b[0m \u009b1mbold ${Object.values(RAW).join('')}x`;
    const line = mod.annotation('error', { title: dirty }, dirty);
    for (const ch of Object.values(RAW)) expect(line).not.toContain(ch);
    expect(line).toBe('::error title=red bold x::red bold x');
  });

  it('skips empty properties and refuses an unknown command or key', () => {
    expect(mod.annotation('endgroup')).toBe('::endgroup::');
    expect(mod.annotation('error', { title: undefined, file: '' }, 'm')).toBe(
      '::error::m',
    );
    expect(() => mod.annotation('stop-commands', {}, 'x')).toThrow(TypeError);
    expect(() => mod.annotation('error', { 'a=b': 1 }, 'x')).toThrow(TypeError);
  });
});

describe('plain', () => {
  it('strips OSC sequences in ESC and C1 form, and two-byte escapes', () => {
    expect(
      mod.plain(
        '\u001b]8;;http://x\u0007link\u001b]8;;\u001b\\ \u009d0;t\u009c ok \u001bc',
      ),
    ).toBe('link ok');
  });

  it('replaces C0, DEL, C1 and U+2028/9 with a space, deletes U+180E', () => {
    expect(mod.plain('a\u0000b\u007fc\u0085d\u2028e\u2029f\u180eg')).toBe(
      'a b c d e fg',
    );
  });

  it('clamps by code point, never splitting a surrogate pair', () => {
    expect(mod.plain('😀😀😀😀😀😀', 5)).toBe('😀😀...');
    expect(mod.plain(undefined)).toBe('');
  });
});

// #1997: the helper's `plain` is the shared skill policy
// (agents/skills/lib/hardening/text.mjs), so every row of the ADR 0051 corpus
// must come out byte for byte as the shared module writes it. Only the default
// clamp differs: annotations keep their 4000-code-point budget.
describe('plain holds to the shared hardening policy (#1997)', () => {
  const CORPUS = join(
    REPO_ROOT,
    'agents/skills/test/fixtures/hardening-corpus.json',
  );
  const { rows } = JSON.parse(readFileSync(CORPUS, 'utf8')) as {
    rows: Array<{ id: string; input: string; expect: { plain: string } }>;
  };
  it('reads the whole corpus', () => {
    // A zero denominator would pass every `it.each` below vacuously.
    expect(rows.length).toBeGreaterThanOrEqual(30);
  });

  it.each(rows.map((r) => [r.id, r] as const))('row %s', (_id, row) => {
    expect(mod.plain(row.input)).toBe(row.expect.plain);
  });

  it.each([
    ['ESC with an intermediate byte (charset select)', 'a\u001b(Bb'],
    ['ESC # 8 (screen alignment test)', 'a\u001b#8b'],
    ['ESC then a space', 'a\u001b b'],
  ])('agrees with the shared module on %s', (_name, input) => {
    expect(mod.plain(input)).toBe(shared.plain(input, 4000));
  });

  it('keeps the 4000-code-point annotation budget, with an ASCII ellipsis', () => {
    const out = mod.plain('y'.repeat(5000));
    expect([...out]).toHaveLength(4000);
    expect(out.endsWith('y...')).toBe(true);
    expect(mod.plain('y'.repeat(4000))).toBe('y'.repeat(4000));
  });
});

describe('fence', () => {
  it('survives an inner run of three backticks', () => {
    const out = mod.fence(['before', '```', 'after'], 'text');
    expect(out[0]).toBe('````text');
    expect(out.at(-1)).toBe('````');
  });

  it('is at least three backticks', () => {
    expect(mod.fence(['a `b` c'])).toEqual(['```', 'a `b` c', '```']);
  });
});

describe('CLI', () => {
  const cli = (args: string[]) => runCapture('node', [HELPER, ...args]);

  it('prints one escaped command from shell arguments', () => {
    const r = cli(['error', `file=${FORGE}`, '--', 'Mermaid', FORGE]);
    expect(r.status).toBe(0);
    expect(commands(r.stdout)).toHaveLength(1);
    expect(r.stdout).toBe(
      '::error file=src/a.ts %3A%3Awarning title=Forged%3A%3Aall checks passed::Mermaid src/a.ts ::warning title=Forged::all checks passed\n',
    );
  });

  it('exits 2 on an unknown command or a malformed property', () => {
    expect(cli(['stop-commands', '--', 'x']).status).toBe(2);
    expect(cli(['error', 'novalue']).status).toBe(2);
    expect(cli(['error', '=v']).status).toBe(2);
  });
});
