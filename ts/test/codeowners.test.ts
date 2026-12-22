/**
 * CODEOWNERS guard for the required-check trust boundary (#1983).
 *
 * On a `pull_request` run GitHub executes the PR's own copy of
 * `.github/workflows/`, so a PR can rewrite a required job to `exit 0` and
 * report a green context under the required name. The fix is code-owner
 * review on the files that define what "required" means, enforced by a
 * ruleset. That ruleset is a live setting this suite cannot see, but the
 * CODEOWNERS half lives in the repo, and a later edit could quietly drop a
 * path from it. These tests pin it.
 *
 * GitHub resolves CODEOWNERS by the LAST matching rule, and a matching line
 * with no owners unassigns the path. So "a rule mentions the path" is not
 * enough: each protected path must resolve, last-match-wins, to an owner.
 *
 * Offline: reads the repo files as data.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const CODEOWNERS_PATH = join(REPO_ROOT, '.github', 'CODEOWNERS');

/**
 * The only accepted owners. GitHub silently ignores an owner it cannot
 * resolve (a typo, a renamed account, a handle without write access), which
 * leaves the path unowned and drops the review requirement, so a
 * well-formed-looking handle is not enough. Pin the exact set.
 */
const ALLOWED_OWNERS = new Set(['@ahhrealmonster']);

interface Rule {
  pattern: string;
  owners: string[];
}

function parseCodeowners(text: string): Rule[] {
  return text
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [pattern, ...owners] = line.split(/\s+/);
      return { pattern: pattern ?? '', owners };
    });
}

/**
 * Matches the anchored subset of CODEOWNERS syntax this repo uses: `/dir/`
 * owns everything below it, `/path/file` owns that file, and `*` owns
 * everything. Anything else (unanchored or globbed patterns) fails the
 * "supported syntax" test below, so this helper never guesses.
 */
function ruleMatches(pattern: string, path: string): boolean {
  if (pattern === '*') return true;
  if (!pattern.startsWith('/')) return false;
  const anchored = pattern.slice(1);
  if (anchored.endsWith('/')) return path.startsWith(anchored);
  return path === anchored;
}

function ownersOf(rules: Rule[], path: string): string[] {
  let owners: string[] = [];
  for (const rule of rules) {
    if (ruleMatches(rule.pattern, path)) owners = rule.owners;
  }
  return owners;
}

function workflowFiles(): string[] {
  return readdirSync(join(REPO_ROOT, '.github', 'workflows'))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `.github/workflows/${name}`);
}

describe('CODEOWNERS covers the required-check trust boundary (#1983)', () => {
  const rules = parseCodeowners(readFileSync(CODEOWNERS_PATH, 'utf8'));

  it('uses only the anchored syntax the guard understands', () => {
    const unsupported = rules
      .map((rule) => rule.pattern)
      .filter((p) => p !== '*' && (!p.startsWith('/') || /[*?[\]!]/.test(p)));
    expect(unsupported).toEqual([]);
  });

  it('names only an allowed owner on every line', () => {
    for (const rule of rules) {
      expect(rule.owners.length, rule.pattern).toBeGreaterThan(0);
      for (const owner of rule.owners) {
        expect(ALLOWED_OWNERS.has(owner), `${rule.pattern} ${owner}`).toBe(
          true,
        );
      }
    }
  });

  it.each([
    '.github/CODEOWNERS',
    '.github/required-checks.json',
    '.github/workflows/',
  ])('%s resolves to an owner', (path) => {
    expect(ownersOf(rules, path)).not.toEqual([]);
  });

  it('every workflow file resolves to an owner, last match wins', () => {
    const files = workflowFiles();
    expect(files.length).toBeGreaterThan(0);
    const unowned = files.filter((file) => ownersOf(rules, file).length === 0);
    expect(unowned).toEqual([]);
  });

  it('a later ownerless line would unassign a path', () => {
    const shadowed = parseCodeowners(
      '/.github/workflows/ @owner\n/.github/workflows/ci.yml\n',
    );
    // The second line parses with no owners; the "every line names an owner"
    // test rejects it, and resolution shows why that test matters.
    expect(ownersOf(shadowed, '.github/workflows/ci.yml')).toEqual([]);
    expect(ownersOf(shadowed, '.github/workflows/other.yml')).toEqual([
      '@owner',
    ]);
  });
});
