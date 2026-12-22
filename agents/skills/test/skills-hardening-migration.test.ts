// The five skills ADR 0051 migrates onto lib/hardening (#1906): batgirl, ivy,
// dev-pipeline, hawk-dove and harley. These cases pin that the local escaper
// copies are gone, that each skill's printers import the shared module, and
// the output changes the migration made on purpose.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveOutDir } from '../claude-code/canary-harley/scripts/out-dir.mjs';
import { safe } from '../claude-code/canary-harley/scripts/safe.mjs';
import { renderMarkdown } from '../claude-code/canary-hawk-dove/scripts/report.mjs';

const SKILLS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'claude-code',
);
const scripts = (skill: string) => path.join(SKILLS, skill, 'scripts');
const read = (skill: string, file: string) =>
  fs.readFileSync(path.join(scripts(skill), file), 'utf8');

const FIVE = [
  'canary-batgirl',
  'canary-ivy',
  'canary-dev-pipeline',
  'canary-hawk-dove',
  'canary-harley',
];

// An ANSI pattern or a hand-kept bidi/zero-width list is the mark of a local
// escaper copy (ADR 0051 Context).
const LOCAL_ESCAPER = /\\(?:u001b|x1b)\\\[|\\u202[a-e]|\\u200b|\\u2066/;

describe('ADR 0051 migration: no local escaper copy is left', () => {
  it('deletes the batgirl and hawk-dove copies outright', () => {
    expect(
      fs.existsSync(path.join(scripts('canary-batgirl'), 'text.mjs')),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(scripts('canary-hawk-dove'), 'escape.mjs')),
    ).toBe(false);
  });

  it.each(FIVE)('%s scripts hold no ANSI or invisible-character list', (s) => {
    const files = fs.readdirSync(scripts(s)).filter((n) => n.endsWith('.mjs'));
    expect(files.length).toBeGreaterThan(2);
    for (const name of files)
      expect(read(s, name), name).not.toMatch(LOCAL_ESCAPER);
  });

  it.each([
    ['canary-batgirl', 'render.mjs'],
    ['canary-ivy', 'text.mjs'],
    ['canary-dev-pipeline', 'render.mjs'],
    ['canary-hawk-dove', 'report.mjs'],
    ['canary-harley', 'safe.mjs'],
  ])('%s %s imports the shared module', (skill, file) => {
    expect(read(skill, file)).toContain("'../../../lib/hardening/text.mjs'");
  });
});

describe('ADR 0051 migration: deliberate output changes', () => {
  it('hawk-dove defangs with escaped brackets, not a zero-width space', () => {
    const report = {
      abstained: true,
      reason: 'see https://x.test (y) a\u202eb\u061c \u200b@u #12',
      floor: 30,
      gates: [],
      malformed: 0,
    };
    const text = renderMarkdown(report);
    expect(text).toContain(
      'see https\\[:\\]//x.test \\(y\\) ab \\[@\\]u \\#12',
    );
    expect(text).not.toMatch(/\p{Cf}/u);
  });

  it.each([
    ['an Arabic letter mark', 'a\u061cb', 'ab'],
    ['zero-width and joiner characters', 'a\u200bb\u2060c\ufeffd', 'abcd'],
    ['a soft hyphen and a tag character', 'a\u00adb\u{e0041}c', 'abc'],
  ])('harley safe() deletes %s, which passed raw before', (_l, input, want) => {
    expect(safe(input)).toBe(want);
  });

  // dev-pipeline's target.mjs keeps its own insideRoot: one more import trips
  // the perf coupling ratio there (0.83 against 0.7), so it is not migrated.
  describe('a child named ..foo is inside, not outside', () => {
    let root: string;
    beforeEach(() => {
      root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mig-')));
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('in harley resolveOutDir', () => {
      const out = resolveOutDir(root, 'tests/generated/..foo');
      expect(out.error).toBeNull();
      expect(out.dir).toBe(path.join(root, 'tests', 'generated', '..foo'));
    });
  });
});
