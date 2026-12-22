/**
 * Overlay provenance and the declared core override for personas (#1976).
 *
 * An overlay's `.canary/personas.json` may extend the persona vocabulary
 * freely (#462). Replacing a CORE persona, or moving the core fallback, is a
 * different act: it changes how much every skill explains to everyone using
 * the engine. Like a layered skill taking a bundled name (ADR 0055), it must be
 * declared, and every resolution names the overlay that supplied the answer.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  effectivePersonaRegistry,
  personaToDict,
  resolvePersona,
  type PersonaRegistry,
} from '../src/core/persona.js';

const BARE = mkdtempSync(join(tmpdir(), 'canary-persona-prov-bare-'));
const SHIPPED = effectivePersonaRegistry({ home: BARE });

function persona(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    label: `Overlay ${id}`,
    audience: `Audience ${id}`,
    depth: 'brief',
    formats: ['bullets'],
    reasoning: true,
    ...over,
  };
}

const labelOf = (r: PersonaRegistry, id: string): string | undefined =>
  r.personas.find((p) => p.id.toLowerCase() === id.toLowerCase())?.label;

const shippedLabel = (id: string): string | undefined => labelOf(SHIPPED, id);

describe('persona overlay provenance (#1976)', () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'canary-persona-prov-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  function writeOverlay(name: string, body: unknown): void {
    const dir = join(home, '.canary', 'overlays', name, '.canary');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'personas.json'), JSON.stringify(body));
  }

  const merged = (): PersonaRegistry => effectivePersonaRegistry({ home });

  describe('an undeclared replacement of a core persona', () => {
    it('keeps the core persona and warns naming the overlay and the id', () => {
      writeOverlay('acme', { personas: [persona('manual')] });
      const reg = merged();
      expect(labelOf(reg, 'manual')).toBe(shippedLabel('manual'));
      expect(reg.personas.find((p) => p.id === 'manual')?.origin).toBe('core');
      expect(reg.warnings).toHaveLength(1);
      expect(reg.warnings?.[0]).toContain("overlay 'acme'");
      expect(reg.warnings?.[0]).toContain("'manual'");
      expect(reg.warnings?.[0]).toContain('"overrides": true');
    });

    it('matches the core id case-insensitively', () => {
      // The probe on the issue: `MANUAL` replaced `manual` with no notice.
      writeOverlay('acme', { personas: [persona('MANUAL')] });
      const reg = merged();
      expect(reg.personas.map((p) => p.id)).toEqual(
        SHIPPED.personas.map((p) => p.id),
      );
      expect(labelOf(reg, 'manual')).toBe(shippedLabel('manual'));
      expect(reg.warnings?.[0]).toContain("'MANUAL'");
    });

    it('surfaces the warning on every resolution, through personaToDict', () => {
      writeOverlay('acme', { personas: [persona('sdet')] });
      const dict = personaToDict(resolvePersona({ explicit: 'sdet', home }));
      expect(dict['origin']).toBe('core');
      expect(dict['warnings']).toEqual([
        expect.stringContaining("overlay 'acme'"),
      ]);
    });
  });

  describe('a declared replacement of a core persona', () => {
    it('is honoured silently, with the overlay as its origin', () => {
      writeOverlay('acme', {
        personas: [persona('manual', { overrides: true })],
      });
      const reg = merged();
      expect(labelOf(reg, 'manual')).toBe('Overlay manual');
      expect(reg.personas.find((p) => p.id === 'manual')?.origin).toBe(
        'overlay:acme',
      );
      expect(reg.warnings).toEqual([]);
    });

    it('is honoured case-insensitively, in place', () => {
      writeOverlay('acme', {
        personas: [persona('MANUAL', { overrides: true })],
      });
      const reg = merged();
      expect(labelOf(reg, 'manual')).toBe('Overlay MANUAL');
      expect(reg.personas).toHaveLength(SHIPPED.personas.length);
      expect(reg.warnings).toEqual([]);
    });

    it('names the overlay in the reason of an explicit resolution', () => {
      writeOverlay('acme', {
        personas: [persona('manual', { overrides: true })],
      });
      const resolved = resolvePersona({ explicit: 'manual', home });
      expect(resolved.origin).toBe('overlay:acme');
      expect(resolved.reason).toContain("overlay 'acme'");
      expect(resolved.warnings).toEqual([]);
    });
  });

  describe('the fallback', () => {
    it('keeps the core fallback against an undeclared move, and warns', () => {
      writeOverlay('acme', { fallback: 'sdet' });
      const reg = merged();
      expect(reg.fallback).toBe(SHIPPED.fallback);
      expect(reg.fallbackOrigin).toBe('core');
      expect(reg.warnings).toHaveLength(1);
      expect(reg.warnings?.[0]).toContain("overlay 'acme'");
      expect(reg.warnings?.[0]).toContain('"overridesFallback": true');
    });

    it('moves on a declared override and names the overlay in reason', () => {
      writeOverlay('acme', { fallback: 'sdet', overridesFallback: true });
      const resolved = resolvePersona({ home });
      expect(resolved.source).toBe('fallback');
      expect(resolved.persona.id).toBe('sdet');
      expect(resolved.fallbackOrigin).toBe('overlay:acme');
      expect(resolved.reason).toContain("overlay 'acme'");
      expect(resolved.warnings).toEqual([]);
    });

    it('names both overlays when one sets the fallback to the other’s persona', () => {
      writeOverlay('people', { personas: [persona('field')] });
      writeOverlay('policy', { fallback: 'field', overridesFallback: true });
      const resolved = resolvePersona({ home });
      expect(resolved.persona.id).toBe('field');
      expect(resolved.origin).toBe('overlay:people');
      expect(resolved.fallbackOrigin).toBe('overlay:policy');
      expect(resolved.reason).toContain("overlay 'people'");
      expect(resolved.reason).toContain("overlay 'policy'");
    });

    it('warns when a declared fallback names no persona', () => {
      writeOverlay('acme', { fallback: 'ghost', overridesFallback: true });
      const reg = merged();
      expect(reg.fallback).toBe(SHIPPED.fallback);
      expect(reg.fallbackOrigin).toBe('core');
      expect(reg.warnings?.[0]).toContain("'ghost'");
    });

    it('needs no declaration to restate the core fallback', () => {
      writeOverlay('acme', { fallback: SHIPPED.fallback.toUpperCase() });
      const reg = merged();
      expect(reg.fallback).toBe(SHIPPED.fallback);
      expect(reg.fallbackOrigin).toBe('core');
      expect(reg.warnings).toEqual([]);
    });
  });

  describe('controls', () => {
    it('adds a new id freely, with its overlay recorded', () => {
      writeOverlay('acme', { personas: [persona('pm')] });
      const reg = merged();
      expect(reg.personas.at(-1)).toMatchObject({
        id: 'pm',
        origin: 'overlay:acme',
      });
      expect(reg.warnings).toEqual([]);
      const resolved = resolvePersona({ explicit: 'pm', home });
      expect(resolved.reason).toContain("overlay 'acme'");
    });

    it('lets a later overlay replace an overlay-added id without declaring', () => {
      writeOverlay('a-first', { personas: [persona('pm', { label: 'A' })] });
      writeOverlay('b-second', { personas: [persona('pm', { label: 'B' })] });
      const reg = merged();
      expect(labelOf(reg, 'pm')).toBe('B');
      expect(reg.personas.at(-1)?.origin).toBe('overlay:b-second');
      expect(reg.warnings).toEqual([]);
    });

    it('is all core, and says nothing of overlays, with none installed', () => {
      const reg = merged();
      expect(reg.personas.every((p) => p.origin === 'core')).toBe(true);
      expect(reg.fallbackOrigin).toBe('core');
      expect(reg.warnings).toEqual([]);
      const resolved = resolvePersona({ home });
      expect(resolved.origin).toBe('core');
      expect(resolved.fallbackOrigin).toBe('core');
      expect(resolved.reason).not.toContain('overlay');
      expect(resolved.warnings).toEqual([]);
    });

    it('reads a caller-built registry with no origins as core', () => {
      const resolved = resolvePersona({
        explicit: 'sdet',
        registry: { ...SHIPPED, personas: [...SHIPPED.personas] },
      });
      expect(resolved.origin).toBe('core');
      expect(resolved.warnings).toEqual([]);
    });
  });

  describe('overlay text in reason and warnings', () => {
    it('strips control and bidi characters from overlay names and ids', () => {
      const name = 'evil\u001b[31m\u202e';
      writeOverlay(name, {
        personas: [persona('pm\u001b[2J'), persona('sdet')],
      });
      const reg = merged();
      const resolved = resolvePersona({ explicit: 'pm\u001b[2J', home });
      for (const text of [resolved.reason, ...(reg.warnings ?? [])]) {
        expect(text).not.toMatch(/[\u001b\u202e]/u);
      }
      expect(resolved.reason).toContain("overlay 'evil'");
    });
  });
});
