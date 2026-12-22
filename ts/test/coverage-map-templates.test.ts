import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  loadTemplates,
  matchesTemplate,
  resolveExtends,
  suggestTemplates,
  type Template,
} from '../src/coverage-map/inputs/templates.js';

const S = 'canary.coverage-template/1';
let dir = '';
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function root(files: Record<string, unknown>): string {
  dir = mkdtempSync(join(tmpdir(), 'cm-templates-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), JSON.stringify(body));
  }
  return dir;
}

const MEMBER_APP = {
  schema: S,
  id: 'acme:member-app',
  match: { kinds: ['web', 'mobile'] },
  journeys: [{ id: 'login', name: 'Sign in', ui: true }],
};
const ADMIN = {
  schema: S,
  id: 'acme:admin-console',
  match: { kinds: ['mfe'], paths: ['**/admin'] },
  journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
};

describe('journey templates (wildcat D12)', () => {
  it('loads <ns>/<name>.json as template <ns>:<name>', () => {
    const r = root({
      '.canary/coverage-templates/acme/member-app.json': MEMBER_APP,
      '.canary/coverage-templates/acme/admin-console.json': ADMIN,
    });
    const { templates, errors } = loadTemplates(r);
    expect(errors).toEqual([]);
    expect(templates.map((t) => t.id)).toEqual([
      'acme:admin-console',
      'acme:member-app',
    ]);
    expect(templates[1]?.journeys).toEqual([
      { id: 'login', name: 'Sign in', ui: true },
    ]);
  });

  it('refuses an id that does not match its path, and an empty journey list', () => {
    const r = root({
      '.canary/coverage-templates/acme/member-app.json': {
        ...MEMBER_APP,
        id: 'acme:other',
      },
      '.canary/coverage-templates/acme/empty.json': {
        ...ADMIN,
        id: 'acme:empty',
        journeys: [],
      },
    });
    expect(loadTemplates(r).errors).toEqual([
      {
        id: 'acme:empty',
        error:
          '.canary/coverage-templates/acme/empty.json: "journeys" must be a non-empty array of { "id", "name", "ui" }',
      },
      {
        id: 'acme:member-app',
        error:
          '.canary/coverage-templates/acme/member-app.json: "id" must be "acme:member-app" (its namespace directory and file name)',
      },
    ]);
  });

  it('refuses a match.paths glob outside the dialect, naming the template and the glob', () => {
    const r = root({
      '.canary/coverage-templates/acme/admin-console.json': {
        ...ADMIN,
        match: { kinds: ['mfe'], paths: ['**/admin', 'console/*.{ts,tsx}'] },
      },
    });
    const { templates, errors } = loadTemplates(r);
    expect(templates).toEqual([]);
    expect(errors).toEqual([
      {
        id: 'acme:admin-console',
        error:
          '.canary/coverage-templates/acme/admin-console.json: template "acme:admin-console": match.paths: unsupported glob "console/*.{ts,tsx}" (brace expansion {a,b} is not supported)',
      },
    ]);
  });

  it('names an extended template that does not exist', () => {
    expect(resolveExtends(['acme:nope'], []).errors).toEqual([
      'extends: template "acme:nope" not found under .canary/coverage-templates/',
    ]);
  });
});

describe('template suggestions (criterion 19)', () => {
  const admin: Template = {
    id: 'acme:admin-console',
    source: 'x',
    match: { kinds: ['mfe'], paths: ['**/admin'] },
    journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
  };
  const mfe = { id: 'console/admin', kind: 'mfe' as const, markers: [] };

  it('matches on every criterion the template names', () => {
    expect(matchesTemplate(mfe, admin)).toBe(true);
    expect(matchesTemplate({ ...mfe, id: 'console/billing' }, admin)).toBe(
      false,
    );
    expect(matchesTemplate({ ...mfe, kind: 'web' }, admin)).toBe(false);
    expect(
      matchesTemplate(mfe, { ...admin, match: { kinds: [], paths: [] } }),
    ).toBe(false);
  });

  it('suggests a matching template that is not extended, and nothing else', () => {
    expect(suggestTemplates([mfe], [admin], [])).toEqual([
      {
        deployable: 'console/admin',
        kind: 'mfe',
        template: 'acme:admin-console',
      },
    ]);
    expect(suggestTemplates([mfe], [admin], ['acme:admin-console'])).toEqual(
      [],
    );
  });
});
