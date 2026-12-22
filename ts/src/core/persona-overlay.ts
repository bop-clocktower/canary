/**
 * Overlay provenance and the declared core override for personas (#1976).
 *
 * An overlay may add persona ids freely (#462). Replacing a CORE persona, or
 * moving the core fallback, changes how much every skill explains to every
 * user, so it has to be declared, the way ADR 0055 makes a layered skill
 * declare that it replaces a bundled one:
 *
 *   - a persona entry whose id matches a core id (case-insensitively) needs
 *     `"overrides": true` on that entry;
 *   - a `fallback` other than the core one needs `"overridesFallback": true`
 *     at the top of the file.
 *
 * Undeclared, the core definition is kept and a warning names the overlay and
 * the id. Keeping core is the refusal: a persona is advice, not a gate, so
 * there is nothing to fail, but the overlay's text never silently becomes the
 * answer. Every merged persona and the fallback carry an `origin`, and
 * `resolvePersona` names a non-core origin in its `reason`.
 *
 * Kept apart from `persona.ts` and generic over the persona shape so it needs
 * no import back from there (no cycle) and that file stops growing.
 */
import { plain } from './hardening/index.js';

/** Where a persona or the fallback came from. */
export type PersonaOrigin = 'core' | `overlay:${string}`;

interface Mergeable {
  id: string;
  origin?: PersonaOrigin;
}

interface MergeableRegistry<P extends Mergeable> {
  fallback: string;
  personas: P[];
  fallbackOrigin?: PersonaOrigin;
  warnings?: string[];
}

/** One overlay's contribution, with its arbitration weight (#333). */
export interface OverlayPersonaLayer<P extends Mergeable> {
  overlay: string;
  /** Declared `precedence` from `overlays.json`; undeclared is 0. */
  precedence: number;
  personas: P[];
  /** A fallback this overlay would rather use, or null to inherit. */
  fallback: string | null;
  /** Lower-cased ids whose entry declared `"overrides": true`. */
  overrides: ReadonlySet<string>;
  /** Whether the file declared `"overridesFallback": true`. */
  overridesFallback: boolean;
}

const lower = (id: string): string => id.trim().toLowerCase();

const quoted = (value: string): string => `'${plain(value)}'`;

function overlayOrigin(overlay: string): PersonaOrigin {
  return `overlay:${overlay}`;
}

/** `overlay '<name>'` for an overlay origin, or null for core. */
function originLabel(origin: PersonaOrigin | undefined): string | null {
  if (origin === undefined || origin === 'core') return null;
  return `overlay ${quoted(origin.slice('overlay:'.length))}`;
}

/** What a resolution reports about where its answer came from. */
export interface PersonaProvenance {
  /** Who supplied the chosen persona. */
  origin: PersonaOrigin;
  /** Who set the registry's fallback. */
  fallbackOrigin: PersonaOrigin;
  /** The registry's refused-override warnings, carried to every consumer. */
  warnings: string[];
}

/**
 * The provenance of one resolution, with `reason` extended to name any
 * overlay that supplied the persona or, for a fallback, set the fallback.
 * A registry the caller built has no origins, and that reads as core.
 */
export function withProvenance(
  choice: { persona: Mergeable; source: string; reason: string },
  registry: Pick<MergeableRegistry<Mergeable>, 'fallbackOrigin' | 'warnings'>,
): PersonaProvenance & { reason: string } {
  const origin = choice.persona.origin ?? 'core';
  const fallbackOrigin = registry.fallbackOrigin ?? 'core';
  const notes = [choice.reason];
  const from = originLabel(origin);
  if (from) notes.push(`persona from ${from}`);
  const setBy =
    choice.source === 'fallback' ? originLabel(fallbackOrigin) : null;
  if (setBy) notes.push(`fallback set by ${setBy}`);
  return {
    reason: notes.join('; '),
    origin,
    fallbackOrigin,
    warnings: [...(registry.warnings ?? [])],
  };
}

/** The ids in a raw `personas` array whose entry says `"overrides": true`. */
export function declaredOverrides(raw: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, overrides } = entry as Record<string, unknown>;
    if (typeof id === 'string' && overrides === true) out.add(lower(id));
  }
  return out;
}

function mergePersonas<P extends Mergeable>(
  personas: P[],
  coreIds: ReadonlySet<string>,
  layer: OverlayPersonaLayer<P>,
  warnings: string[],
): void {
  const origin = overlayOrigin(layer.overlay);
  for (const persona of layer.personas) {
    const want = lower(persona.id);
    const at = personas.findIndex((p) => lower(p.id) === want);
    if (at < 0) {
      personas.push({ ...persona, origin });
    } else if (coreIds.has(want) && !layer.overrides.has(want)) {
      warnings.push(
        `${originLabel(origin)} redefines core persona ${quoted(persona.id)}` +
          ' without "overrides": true, so the core persona was kept',
      );
    } else {
      personas[at] = { ...persona, origin };
    }
  }
}

interface FallbackChoice {
  fallback: string;
  origin: PersonaOrigin;
}

function mergeFallback(
  current: FallbackChoice,
  core: string,
  layer: OverlayPersonaLayer<Mergeable>,
  warnings: string[],
): FallbackChoice {
  if (layer.fallback === null) return current;
  if (lower(layer.fallback) === lower(core)) {
    return { fallback: core, origin: 'core' };
  }
  const origin = overlayOrigin(layer.overlay);
  if (!layer.overridesFallback) {
    warnings.push(
      `${originLabel(origin)} moves the core fallback to ` +
        `${quoted(layer.fallback)} without "overridesFallback": true, so ` +
        `${quoted(core)} was kept`,
    );
    return current;
  }
  return { fallback: layer.fallback, origin };
}

/**
 * Fold overlay layers onto the base registry, recording where each persona
 * and the fallback came from.
 *
 * Layers apply in ascending `(precedence, overlay-name)` order and the last
 * writer wins, the rule `skill-registry.ts` uses for skill collisions. A core
 * id is replaced in place, so the vocabulary is never reordered, and only when
 * declared. An id another overlay added is not core and needs no declaration.
 */
export function mergePersonaRegistries<
  P extends Mergeable,
  R extends MergeableRegistry<P>,
>(base: R, layers: readonly OverlayPersonaLayer<P>[]): R {
  const ordered = [...layers].sort(
    (a, b) => a.precedence - b.precedence || a.overlay.localeCompare(b.overlay),
  );
  const personas = base.personas.map((p) => ({
    ...p,
    origin: p.origin ?? 'core',
  }));
  const coreIds = new Set(base.personas.map((p) => lower(p.id)));
  const warnings: string[] = [];
  let choice: FallbackChoice = { fallback: base.fallback, origin: 'core' };
  for (const layer of ordered) {
    mergePersonas(personas, coreIds, layer, warnings);
    choice = mergeFallback(choice, base.fallback, layer, warnings);
  }
  // An overlay fallback naming nothing is worse than no opinion: it would
  // silently demote resolution to "first persona in the list".
  // A broken CORE fallback is the base loader's business, not an overlay's.
  const named = personas.some((p) => lower(p.id) === lower(choice.fallback));
  if (choice.origin !== 'core' && !named) {
    warnings.push(
      `${originLabel(choice.origin)} names fallback ` +
        `${quoted(choice.fallback)}, which is no persona, so ` +
        `${quoted(base.fallback)} was kept`,
    );
    choice = { fallback: base.fallback, origin: 'core' };
  }
  return {
    ...base,
    personas,
    fallback: choice.fallback,
    fallbackOrigin: choice.origin,
    warnings,
  };
}
