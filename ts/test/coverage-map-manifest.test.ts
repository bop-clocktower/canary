import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { loadManifest } from '../src/coverage-map/inputs/manifest.js';

const S = 'canary.coverage-config/1';
const ISSUE = 'https://github.com/acme/app/issues/1';
let dir = '';
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function root(files: Record<string, unknown>): string {
  dir = mkdtempSync(join(tmpdir(), 'cm-manifest-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(
      join(dir, rel),
      typeof body === 'string' ? body : JSON.stringify(body),
    );
  }
  return dir;
}

describe('manifest (canary.coverage-config/1)', () => {
  it('reports nothing when there is no manifest', () => {
    expect(loadManifest(root({}))).toEqual({ manifest: null, errors: [] });
  });

  it('names a manifest the caller asked for that does not exist', () => {
    expect(loadManifest(root({}), 'ops/coverage.json')).toEqual({
      manifest: null,
      errors: ['ops/coverage.json: not found'],
    });
  });

  it('reads extends, notApplicable, journeys, noUi, waivers and window, tolerating links', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        extends: ['acme:member-app'],
        notApplicable: [
          {
            journey: 'acme:member-app/points-history',
            reason: 'Not shown',
            issue: ISSUE,
          },
        ],
        journeys: [
          { id: 'login', paths: ['apps/web/e2e/**'] },
          {
            id: 'feed-ingest',
            name: 'Partner feed',
            ui: false,
            deployables: ['apps/api'],
          },
        ],
        noUi: ['feed-ingest'],
        waivers: [
          {
            journey: 'login',
            depth: 'manual',
            reason: 'Exploratory only',
            issue: ISSUE,
          },
        ],
        window: { manual: '30d' },
        links: [],
      },
    });
    expect(loadManifest(r)).toEqual({
      errors: [],
      manifest: {
        path: '.canary/coverage.json',
        extends: ['acme:member-app'],
        notApplicable: [
          {
            journey: 'acme:member-app/points-history',
            reason: 'Not shown',
            issue: ISSUE,
          },
        ],
        journeys: [
          {
            id: 'login',
            name: null,
            ui: null,
            deployables: [],
            paths: ['apps/web/e2e/**'],
          },
          {
            id: 'feed-ingest',
            name: 'Partner feed',
            ui: false,
            deployables: ['apps/api'],
            paths: [],
          },
        ],
        noUi: ['feed-ingest'],
        ignore: [],
        waivers: [
          {
            journey: 'login',
            depth: 'manual',
            reason: 'Exploratory only',
            issue: ISSUE,
          },
        ],
        window: { manual: 30 },
      },
    });
  });

  it('reads ignore entries, each with a glob and a reason (I5)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        ignore: [{ path: 'test/fixtures/**', reason: 'Fixture apps' }],
      },
    });
    expect(loadManifest(r).manifest?.ignore).toEqual([
      { path: 'test/fixtures/**', reason: 'Fixture apps' },
    ]);
  });

  it('names the ignore entry missing a reason, and a bad ignore glob (I5, I6)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        ignore: [
          { path: 'examples/**' },
          { path: './fixtures/**', reason: 'Fixtures' },
          'demo/**',
        ],
      },
    });
    expect(loadManifest(r)).toEqual({
      manifest: null,
      errors: [
        '.canary/coverage.json: ignore[0] ("examples/**"): "reason" required',
        expect.stringMatching(
          /^\.canary\/coverage\.json: ignore\[1\]\.path: unsupported glob "\.\/fixtures\/\*\*" \(leading/,
        ),
        '.canary/coverage.json: ignore[2]: "path" and "reason" required',
      ],
    });
  });

  it('fails validation when notApplicable lacks reason or issue (criterion 18)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        notApplicable: [
          { journey: 'acme:member-app/points-history', issue: ISSUE },
          { journey: 'acme:member-app/profile', reason: ' ' },
        ],
      },
    });
    expect(loadManifest(r)).toEqual({
      manifest: null,
      errors: [
        '.canary/coverage.json: notApplicable[0]: "reason" required',
        '.canary/coverage.json: notApplicable[1]: "reason", "issue" required',
      ],
    });
  });

  it('reads journeys from another file, as an array or under "journeys"', () => {
    const a = root({
      '.canary/coverage.json': {
        schema: S,
        journeys: { from: 'scripts/areas.json' },
      },
      'scripts/areas.json': [{ id: 'login' }],
    });
    expect(loadManifest(a).manifest?.journeys.map((j) => j.id)).toEqual([
      'login',
    ]);
    const b = root({
      '.canary/coverage.json': {
        schema: S,
        journeys: { from: 'scripts/areas.json' },
      },
      'scripts/areas.json': { journeys: [{ id: 'lookup' }] },
    });
    expect(loadManifest(b).manifest?.journeys.map((j) => j.id)).toEqual([
      'lookup',
    ]);
  });

  it('names the file when journeys.from is missing or another shape', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        journeys: { from: 'scripts/test-areas.json' },
      },
    });
    expect(loadManifest(r).errors[0]).toMatch(
      /^journeys\.from scripts\/test-areas\.json: /,
    );
  });

  it('refuses a wrong schema, a malformed journey and a non-object manifest', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: 'x',
        journeys: [{ id: 'a', ui: 'no' }],
        extends: 'acme:x',
      },
    });
    expect(loadManifest(r).errors).toEqual([
      '.canary/coverage.json: "schema" must be "canary.coverage-config/1"',
      '.canary/coverage.json: "extends" must be an array of strings',
      '.canary/coverage.json: journeys[0] needs a string "id"; "ui" must be a boolean and "deployables"/"paths" arrays of strings',
    ]);
    expect(
      loadManifest(root({ '.canary/coverage.json': '[1]' })).errors,
    ).toEqual(['.canary/coverage.json: not a JSON object']);
  });

  it('names every journey glob the dialect does not support (I6)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        journeys: [
          { id: 'login', paths: ['apps/web/**/*.{ts,tsx}', 'apps/web/e2e/**'] },
          { id: 'cart', paths: ['./apps/shop/**'] },
        ],
      },
    });
    expect(loadManifest(r)).toEqual({
      manifest: null,
      errors: [
        expect.stringMatching(
          /journeys\[0\]\.paths: unsupported glob "apps\/web\/\*\*\/\*\.\{ts,tsx\}" \(brace/,
        ),
        expect.stringMatching(
          /journeys\[1\]\.paths: unsupported glob "\.\/apps\/shop\/\*\*" \(leading/,
        ),
      ],
    });
  });

  it('rejects a trailing / but accepts a path with no extension (#1988, N6)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        journeys: [
          { id: 'deploy', paths: ['apps/web/Dockerfile', 'apps/web/lib/'] },
        ],
        ignore: [{ path: 'apps/legacy/', reason: 'Retired' }],
      },
    });
    expect(loadManifest(r).errors).toEqual([
      expect.stringMatching(
        /journeys\[0\]\.paths: unsupported glob "apps\/web\/lib\/" \(a trailing \/ .*use "apps\/web\/lib\/\*\*"/,
      ),
      expect.stringMatching(
        /ignore\[0\]\.path: unsupported glob "apps\/legacy\/" \(a trailing \/ .*drop it/,
      ),
    ]);
  });

  it('reads a manifest at another path', () => {
    const r = root({ 'cfg/cov.json': { schema: S, extends: ['acme:x'] } });
    expect(loadManifest(r, 'cfg/cov.json').manifest?.extends).toEqual([
      'acme:x',
    ]);
  });

  it('fails validation when a waiver lacks its issue (criterion 7)', () => {
    const r = root({
      '.canary/coverage.json': {
        schema: S,
        waivers: [{ journey: 'login', depth: 'ui_e2e', reason: 'SSO' }],
        window: { unit: '2w' },
      },
    });
    expect(loadManifest(r)).toEqual({
      manifest: null,
      errors: [
        '.canary/coverage.json: waivers[0]: "issue" required',
        '.canary/coverage.json: window.unit: must be "<days>d" with 1 to 9999 days, e.g. "30d"',
      ],
    });
  });
});
