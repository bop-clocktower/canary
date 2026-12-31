/**
 * Lint guard: a bare identifier handed to an output sink must be one a human
 * has reviewed as canary-owned (#2015, phase 3 of #1966).
 *
 * ./raw-output-sinks.test.ts checks every value COMPOSED into a `*.out` /
 * `*.err` argument. A bare argument (`deps.out(notice)`, `sink.err(line)`)
 * hides how its value was built, so that guard cannot see it by
 * construction. This one finds every such call in ts/src, on any receiver,
 * including through another
 * name for the sink (#2089, ./support/output-sinks-testkit.ts), and requires each to
 * be either:
 *
 *   - a SCREAMING_CASE constant (canary's own wording), or typed number,
 *     boolean or a string-literal union, which cannot carry a control
 *     character; or
 *   - listed in fixtures/bare-output-sinks-allowlist.json under
 *     `<file> <identifier>`, with the exact count and a reason that says why
 *     the value is canary-owned or neutralised field by field.
 *
 * A new bare sink fails until it is reviewed and listed, and a removed one
 * fails until its entry is lowered, so the list cannot rot silently.
 */
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { ALIASED, scanPlant } from './support/output-sinks-plants.js';
import {
  TS_ROOT,
  safeType,
  scanSource,
  type SinkScan,
} from './support/output-sinks-testkit.js';

const ALLOWLIST = join(
  TS_ROOT,
  'test/fixtures/bare-output-sinks-allowlist.json',
);

type Scan = { sinks: number; bare: number; sites: Record<string, string[]> };

/** Every sink handed a bare identifier that is not safe by name or type. */
function bareSites({ checker, sinks }: SinkScan): Scan {
  const result: Scan = { sinks: sinks.length, bare: 0, sites: {} };
  for (const { sf, call } of sinks) {
    const id = call.arguments[0]!;
    if (!ts.isIdentifier(id)) continue;
    result.bare++;
    if (/^[A-Z][A-Z0-9_]*$/.test(id.text) || safeType(checker, id)) continue;
    const rel = relative(TS_ROOT, sf.fileName);
    const line = sf.getLineAndCharacterOfPosition(id.getStart()).line;
    (result.sites[`${rel} ${id.text}`] ??= []).push(
      `${rel}:${line + 1} ${call.getText(sf)}`,
    );
  }
  return result;
}

const result = bareSites(scanSource());
const allowed = JSON.parse(readFileSync(ALLOWLIST, 'utf8')) as {
  entries: Record<string, { count: number; reason: string }>;
};

describe('bare output sinks (#2015)', () => {
  it('scans a real denominator, so it cannot pass by matching nothing', () => {
    expect(result.sinks).toBeGreaterThan(300);
    expect(result.bare).toBeGreaterThan(20);
    expect(Object.keys(result.sites).length).toBeGreaterThan(5);
  });

  /** The bare identifiers a planted source prints. */
  const probe = (src: string): string[] =>
    Object.keys(bareSites(scanPlant(src)).sites).map((k) => k.split(' ')[1]!);

  it('flags a planted bare sink on any receiver, and passes a constant', () => {
    expect(
      probe('deps.out(a); sink.err(b); ctx.deps.out(c); p.err?.(name)'),
    ).toEqual(['a', 'b', 'c', 'name']);
    expect(probe('deps.out(NOTICE); deps.out(`x`); deps.out(text(a))')).toEqual(
      [],
    );
  });

  it.each(Object.entries(ALIASED))(
    'sees through %s, and passes a constant (#2089)',
    (_how, plant) => {
      expect(probe(plant('name'))).toEqual(['name']);
      expect(probe(plant('NOTICE'))).toEqual([]);
    },
  );

  it('does not take a path option named `out` for a sink', () => {
    const src = 'function f(v: string) { g(v); } f(opts.out);';
    expect(probe(`declare function g(v: string): void; ${src}`)).toEqual([]);
  });

  it('lists every unreviewed bare sink in the allowlist', () => {
    const extra = Object.keys(result.sites).filter(
      (k) => !(k in allowed.entries),
    );
    expect(extra.map((k) => result.sites[k]!.join('\n'))).toEqual([]);
  });

  it.each(Object.entries(allowed.entries))(
    '%s holds exactly its reviewed count, with a reason',
    (key, entry) => {
      expect(entry.reason.trim().length).toBeGreaterThan(20);
      const sites = result.sites[key] ?? [];
      // More: a new bare sink, listed in the message. Fewer: lower the entry.
      expect(sites.length, sites.join('\n')).toBe(entry.count);
    },
  );
});
