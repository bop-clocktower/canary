/**
 * The report header prints gh- and config-sourced text inert (#1961).
 *
 * `batwoman.yml` runs on push to `main`, so a merged fork PR's title reaches a
 * trusted run's log through the "Closed by" line. Each header field that
 * carries text canary did not write is planted with the #1966 hostile value
 * and must come out with no escape, hidden character or forged line.
 */
import { describe, expect, it } from 'vitest';

import { renderReport } from '../src/analysis/batwoman/render.js';
import { resolvePersona, type PersonaRegistry } from '../src/core/persona.js';
import type { ClosureHeader } from '../src/analysis/batwoman/verdict.js';
import { FIXTURE_REGISTRY, HEADER, MIXED } from './batwoman-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

/** Probe p03 from the output-sink audit, verbatim. */
const P03 =
  'fix: x \u001b]8;;https://e.test\u0007click\u001b]8;;\u0007 ' +
  '\u202erev \u200bzw \u001b[2J';

function report(
  header: Partial<ClosureHeader> = {},
  options: {
    repo?: string;
    explicit?: string | null;
    registry?: PersonaRegistry;
  } = {},
): string {
  return renderReport({
    header: { ...HEADER, ...header },
    repo: options.repo ?? 'canary',
    verdicts: MIXED,
    persona: resolvePersona({
      explicit: options.explicit ?? null,
      registry: options.registry ?? FIXTURE_REGISTRY,
    }),
  });
}

const closedBy = (output: string): string =>
  output.split('\n').find((line) => line.includes('Closed by')) ?? '';

describe('batwoman report header, hostile text (#1961)', () => {
  it('prints probe p03 as one inert line of its visible words', () => {
    const output = report({ mergeSubject: P03 });
    expectInert(output);
    expect(output).not.toContain('https://e.test');
    expect(closedBy(output)).toBe('  Closed by  1e0c05b fix: x click rev zw');
  });

  it('neutralises a hostile merge subject', () => {
    expectInert(report({ mergeSubject: HOSTILE }));
  });

  it('neutralises a merge sha that is not an oid', () => {
    expectInert(report({ mergeSha: HOSTILE }));
  });

  it('neutralises the repository name', () => {
    const output = report({}, { repo: HOSTILE });
    expectInert(output);
    expect(output.split('\n')[0]).toMatch(/^canary batwoman — evil/);
  });

  it('neutralises an unknown register named in the persona reason', () => {
    expectInert(report({}, { explicit: HOSTILE }));
  });

  it('neutralises a persona label from the registry', () => {
    // The fallback persona, so it is the one the header prints.
    const registry: PersonaRegistry = {
      ...FIXTURE_REGISTRY,
      personas: FIXTURE_REGISTRY.personas.map((p) =>
        p.id === 'junior' ? { ...p, label: HOSTILE } : p,
      ),
    };
    expectInert(report({}, { registry }));
  });

  it('prints an ordinary title, a full oid and the register unchanged', () => {
    const oid = 'abcdef0123456789abcdef0123456789abcdef01';
    const output = report({ mergeSha: oid });
    expect(closedBy(output)).toBe(
      '  Closed by  abcdef0 fix(ci): make the refresh-baseline label ' +
        'refresh the',
    );
    expect(output).toContain('  Register   junior (Junior SDET) — fallback:');
    expect(output.split('\n')[0]).toBe('canary batwoman — canary#749');
  });
});
