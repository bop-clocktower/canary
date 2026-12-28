import { describe, expect, it } from 'vitest';

import {
  directoryPaths,
  mergeJourneys,
  unknownDeployables,
} from '../src/coverage-map/inputs/journeys.js';
import type { Manifest } from '../src/coverage-map/inputs/manifest.js';
import type { Template } from '../src/coverage-map/inputs/templates.js';
import type { Journey } from '../src/coverage-map/types.js';

const MEMBER_APP: Template = {
  id: 'acme:member-app',
  source: 'x',
  match: { kinds: ['web'], paths: [] },
  journeys: [
    { id: 'login', name: 'Sign in', ui: true },
    { id: 'profile', name: 'Edit profile', ui: true },
    { id: 'points-history', name: 'Points history', ui: true },
  ],
};
const ISSUE = 'https://github.com/acme/app/issues/1';

function manifest(over: Partial<Manifest> = {}): Manifest {
  return {
    path: '.canary/coverage.json',
    extends: ['acme:member-app'],
    notApplicable: [],
    journeys: [],
    noUi: [],
    ignore: [],
    waivers: [],
    window: {},
    ...over,
  };
}

describe('mergeJourneys (criterion 18)', () => {
  it('adds every template journey as required', () => {
    const { journeys, errors } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest(),
      features: [],
    });
    expect(errors).toEqual([]);
    expect(journeys.map((j) => [j.id, j.template, j.sources])).toEqual([
      ['login', 'acme:member-app', ['template']],
      ['profile', 'acme:member-app', ['template']],
      ['points-history', 'acme:member-app', ['template']],
    ]);
  });

  it('merges a repo journey with the same id, adding paths and deployables', () => {
    const { journeys } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest({
        journeys: [
          {
            id: 'login',
            name: null,
            ui: null,
            deployables: ['apps/web'],
            paths: ['apps/web/e2e/**'],
          },
        ],
      }),
      features: [],
    });
    expect(journeys[0]).toMatchObject({
      id: 'login',
      name: 'Sign in',
      deployables: ['apps/web'],
      paths: ['apps/web/e2e/**'],
      sources: ['template', 'manifest'],
    });
  });

  it('marks a notApplicable template journey excluded, by <template>/<id> or bare id', () => {
    const { journeys, errors } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest({
        notApplicable: [
          {
            journey: 'acme:member-app/points-history',
            reason: 'Not shown',
            issue: ISSUE,
          },
          { journey: 'profile', reason: 'Later', issue: ISSUE },
        ],
      }),
      features: [],
    });
    expect(errors).toEqual([]);
    expect(journeys.map((j) => j.excluded)).toEqual([
      null,
      { reason: 'Later', issue: ISSUE },
      { reason: 'Not shown', issue: ISSUE },
    ]);
  });

  it('refuses notApplicable on a journey no extended template has', () => {
    const { errors } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest({
        journeys: [
          { id: 'own', name: null, ui: null, deployables: [], paths: [] },
        ],
        notApplicable: [
          { journey: 'own', reason: 'r', issue: ISSUE },
          { journey: 'acme:other/login', reason: 'r', issue: ISSUE },
        ],
      }),
      features: [],
    });
    expect(errors).toEqual([
      '.canary/coverage.json: notApplicable[0]: "own" is not a journey from an extended template',
      '.canary/coverage.json: notApplicable[1]: "acme:other/login" is not a journey from an extended template',
    ]);
  });

  it('applies noUi to a repo journey and refuses it on a template journey', () => {
    const { journeys, errors } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest({
        journeys: [
          {
            id: 'feed-ingest',
            name: null,
            ui: null,
            deployables: [],
            paths: [],
          },
        ],
        noUi: ['feed-ingest', 'login', 'ghost'],
      }),
      features: [],
    });
    expect(journeys.find((j) => j.id === 'feed-ingest')?.ui).toBe(false);
    expect(errors).toEqual([
      'noUi: "login" comes from template acme:member-app; drop it with notApplicable instead',
      'noUi: "ghost" is not a declared journey',
    ]);
  });

  it('refuses a repo ui that contradicts the template, and a journey declared twice', () => {
    const { errors } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: manifest({
        journeys: [
          { id: 'login', name: null, ui: false, deployables: [], paths: [] },
          { id: 'x', name: null, ui: null, deployables: [], paths: [] },
          { id: 'x', name: null, ui: null, deployables: [], paths: [] },
        ],
      }),
      features: [],
    });
    expect(errors).toEqual([
      '.canary/coverage.json: journey "login" takes "ui" from template acme:member-app; drop it with notApplicable instead',
      '.canary/coverage.json: journey "x" is declared twice',
    ]);
  });

  it('refuses one journey id in two extended templates', () => {
    const twin: Template = {
      ...MEMBER_APP,
      id: 'acme:twin',
      journeys: [{ id: 'login', name: 'x', ui: true }],
    };
    expect(
      mergeJourneys({
        extended: [MEMBER_APP, twin],
        manifest: null,
        features: [],
      }).errors,
    ).toEqual([
      'extends: journey "login" is in both acme:member-app and acme:twin',
    ]);
  });

  it('shows a journey only the suite names as undeclared', () => {
    const { journeys } = mergeJourneys({
      extended: [MEMBER_APP],
      manifest: null,
      features: ['login', 'checkout'],
    });
    expect(journeys.find((j) => j.id === 'login')?.sources).toEqual([
      'template',
      'suite',
    ]);
    expect(journeys.find((j) => j.id === 'checkout')).toMatchObject({
      undeclared: true,
      ui: true,
      sources: ['suite'],
      template: null,
    });
  });
});

describe('unknownDeployables (S5)', () => {
  it('names the journey and each entry that matches no discovered deployable', () => {
    const { journeys } = mergeJourneys({
      extended: [],
      manifest: manifest({
        extends: [],
        journeys: [
          {
            id: 'login',
            name: null,
            ui: null,
            deployables: ['./apps/web', 'apps/api'],
            paths: [],
          },
          {
            id: 'feed',
            name: null,
            ui: false,
            deployables: ['apps/api/'],
            paths: [],
          },
        ],
      }),
      features: [],
    });
    expect(
      unknownDeployables(
        journeys,
        ['apps/api', 'apps/web'],
        '.canary/coverage.json',
      ),
    ).toEqual([
      '.canary/coverage.json: journey "login" names deployable "./apps/web", which is not a discovered deployable (discovered: apps/api, apps/web)',
      '.canary/coverage.json: journey "feed" names deployable "apps/api/", which is not a discovered deployable (discovered: apps/api, apps/web)',
    ]);
  });

  it('returns nothing when every entry is a discovered id', () => {
    const { journeys } = mergeJourneys({
      extended: [],
      manifest: manifest({
        extends: [],
        journeys: [
          {
            id: 'login',
            name: null,
            ui: null,
            deployables: ['apps/web'],
            paths: [],
          },
        ],
      }),
      features: [],
    });
    expect(unknownDeployables(journeys, ['apps/web'], 'm.json')).toEqual([]);
  });
});

describe('directoryPaths (#1988)', () => {
  const journey = (id: string, paths: string[]): Journey => ({
    id,
    name: id,
    ui: true,
    deployables: [],
    paths,
    sources: ['manifest'],
    template: null,
    undeclared: false,
    excluded: null,
  });
  const files = ['apps/web/Dockerfile', 'apps/web/e2e/login.spec.ts'];

  it('names a path that is a listed directory, suggesting dir/**', () => {
    expect(
      directoryPaths([journey('login', ['apps/web/e2e'])], files, 'cov.json'),
    ).toEqual([
      'cov.json: journey "login" path "apps/web/e2e" is a directory, which matches no file; use "apps/web/e2e/**" for every file under it',
    ]);
  });

  it('accepts a file without an extension and a glob', () => {
    expect(
      directoryPaths(
        [journey('deploy', ['apps/web/Dockerfile', 'apps/web/e2e/**'])],
        files,
        'cov.json',
      ),
    ).toEqual([]);
  });
});
