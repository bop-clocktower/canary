'use strict';

/**
 * Overlay skill-name conflict detection (#333).
 *
 * When two registered overlays ship a skill of the same name, which definition
 * wins was previously undefined and undocumented. This module detects those
 * collisions and decides — from each overlay's declared `precedence` — whether
 * the winner is *declared* (resolved) or *accidental* (unresolved).
 *
 * A skill's name is the one the loader keys on: frontmatter `name:`, else the
 * directory (#1973). Keying on the directory let two overlays ship the same
 * skill under different directory names while the loader silently dropped one.
 *
 * Winner rule (must match the engine skill loader, ts/src/core/skill-registry):
 * among the overlays contending for a skill name, the one with the highest
 * `precedence` wins; a null/absent precedence counts as 0. The collision is
 * only **resolved** when exactly one overlay holds that highest value —
 * otherwise the winner is arbitrary (directory-name order) and `doctor` flags
 * it so the operator declares a precedence.
 */

import * as path from 'node:path';
import { declaredSkills } from './core-skills.js';
import { text } from './inert.js';
import type { OverlayEntry, OverlayRegistry } from './overlays-registry.js';

/** One overlay contending for a skill name, with its effective precedence. */
export interface Contender {
  overlay: string;
  /** Declared precedence, or 0 when the entry left it null/absent. */
  precedence: number;
  /** The skill's directory in that overlay; may differ from the name (#1973). */
  directory: string;
}

/** A skill name shipped by two or more registered overlays. */
export interface SkillConflict {
  /** The declared name (`name:`, else the directory) the loader keys on. */
  skill: string;
  /** All contending overlays, ordered by precedence desc then name asc. */
  contenders: Contender[];
  /** The overlay that wins by declared precedence, or null when it is a tie. */
  winner: string | null;
  /** True iff a single overlay holds the highest precedence. */
  resolved: boolean;
}

/** A skill as an overlay ships it: its declared name and its directory. */
interface OverlaySkill {
  name: string;
  directory: string;
}

export interface ConflictDeps {
  /**
   * List the skills an overlay ships. Injectable for tests; a bare string is
   * a skill whose name and directory agree.
   */
  readSkillNames?: (entry: OverlayEntry) => Array<string | OverlaySkill>;
}

/** Effective precedence: null/absent is 0. */
function effectivePrecedence(entry: OverlayEntry): number {
  return typeof entry.precedence === 'number' ? entry.precedence : 0;
}

/**
 * The skills an overlay ships, read from `<overlay>/.canary/skills/<dir>/
 * SKILL.md`, each under its declared name. A missing or unreadable skills dir
 * or SKILL.md yields nothing (never throws), as in the loader.
 */
function readOverlaySkills(entry: OverlayEntry): OverlaySkill[] {
  // A hand-edited overlays.json (which #333 invites, to add `precedence`) may
  // carry an entry with no `path`. Tolerate it rather than throwing — the
  // "never throws" contract must hold before path.join, not only around readdir.
  if (typeof entry.path !== 'string' || entry.path === '') return [];
  return declaredSkills(path.join(entry.path, '.canary', 'skills'));
}

/** The declared names an overlay ships (see {@link readOverlaySkills}). */
export function readOverlaySkillNames(entry: OverlayEntry): string[] {
  return readOverlaySkills(entry).map((s) => s.name);
}

/**
 * Detect skill-name collisions across the registered overlays. Returns one
 * {@link SkillConflict} per skill name shipped by two or more overlays (or
 * by two directories of one overlay), sorted by skill name.
 */
export function detectSkillConflicts(
  reg: OverlayRegistry,
  deps: ConflictDeps = {},
): SkillConflict[] {
  const readSkills = deps.readSkillNames ?? readOverlaySkills;

  // skill name -> contending overlays
  const bySkill = new Map<string, Contender[]>();
  for (const entry of reg.overlays) {
    const precedence = effectivePrecedence(entry);
    for (const s of readSkills(entry)) {
      const { name, directory } =
        typeof s === 'string' ? { name: s, directory: s } : s;
      const list = bySkill.get(name) ?? [];
      list.push({ overlay: entry.name, precedence, directory });
      bySkill.set(name, list);
    }
  }

  const conflicts: SkillConflict[] = [];
  for (const [skill, contenders] of bySkill) {
    if (contenders.length < 2) continue;
    const ordered = [...contenders].sort(
      (a, b) =>
        b.precedence - a.precedence ||
        a.overlay.localeCompare(b.overlay) ||
        a.directory.localeCompare(b.directory),
    );
    const top = ordered[0].precedence;
    const topHolders = ordered.filter((c) => c.precedence === top);
    const resolved = topHolders.length === 1;
    conflicts.push({
      skill,
      contenders: ordered,
      winner: resolved ? topHolders[0].overlay : null,
      resolved,
    });
  }

  return conflicts.sort((a, b) => a.skill.localeCompare(b.skill));
}

/** ` (directory <d>)` when a contender's directory differs from the name. */
function directoryNote(skill: string, ct: Contender): string {
  return ct.directory === skill ? '' : ` (directory ${text(ct.directory)})`;
}

/** The contenders for `overlay list --conflicts`, made inert for a terminal. */
export function contenderList(c: SkillConflict): string {
  return c.contenders
    .map(
      (ct) =>
        `${text(ct.overlay)}${directoryNote(c.skill, ct)} (precedence ${ct.precedence})`,
    )
    .join(', ');
}

/** A conflict for doctor's one-line label: the name, plus any odd directory. */
export function conflictLabel(c: SkillConflict): string {
  const notes = c.contenders
    .filter((ct) => ct.directory !== c.skill)
    .map((ct) => `${text(ct.overlay)}/${text(ct.directory)}`);
  return notes.length === 0
    ? text(c.skill)
    : `${text(c.skill)} (as ${notes.join(', ')})`;
}
