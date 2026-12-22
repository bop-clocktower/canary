import { describe, expect, it } from 'vitest';

import {
  CORE_FINDERS,
  nextRouteFinder,
  openApiFinder,
  runFinders,
  type EndpointFinder,
} from '../src/coverage-map/inputs/endpoints.js';
import type { Deployable } from '../src/coverage-map/types.js';

const WEB: Deployable = { id: 'apps/web', kind: 'web', markers: [] };
const PKG: Deployable = { id: 'packages/ui', kind: 'package', markers: [] };

const noFail = (error: string): void => {
  throw new Error(`unexpected finder failure: ${error}`);
};

function reader(tree: Record<string, string>) {
  return (rel: string): string | null => tree[rel] ?? null;
}

describe('Next.js route handlers', () => {
  const tree = {
    'apps/web/app/api/members/route.ts':
      'export async function GET() {}\nexport const POST = 1;',
    'apps/web/app/(account)/profile/route.ts': 'export function PUT() {}',
    'apps/web/src/app/@modal/route.ts': 'export default 1;',
    'apps/web/pages/api/health.ts': '',
    'apps/web/pages/api/users/index.ts': '',
    'apps/web/app/page.tsx': '',
  };
  const files = Object.keys(tree).map((f) => f.slice('apps/web/'.length));

  it('lists app-router methods and pages/api routes, dropping route groups and slots', () => {
    const found = nextRouteFinder.find({
      deployable: WEB,
      files,
      read: (rel) => reader(tree)(`apps/web/${rel}`),
      fail: noFail,
    });
    expect(found.map((e) => `${e.method} ${e.path}`).sort()).toEqual([
      '* /',
      '* /api/health',
      '* /api/users',
      'GET /api/members',
      'POST /api/members',
      'PUT /profile',
    ]);
  });
});

describe('runFinders', () => {
  it('runs finders only on their kinds, with repo-relative sources, sorted', () => {
    const owned = new Map([
      ['apps/web', ['app/api/members/route.ts']],
      ['packages/ui', ['app/api/x/route.ts']],
    ]);
    const read = reader({
      'apps/web/app/api/members/route.ts': 'export function GET() {}',
    });
    expect(runFinders(CORE_FINDERS, [WEB, PKG], owned, read)).toEqual({
      endpoints: [
        {
          deployable: 'apps/web',
          finder: 'nextjs-routes',
          method: 'GET',
          path: '/api/members',
          source: 'apps/web/app/api/members/route.ts',
        },
      ],
      failures: [],
    });
  });

  it('records a finder that throws instead of dropping it', () => {
    const boom: EndpointFinder = {
      name: 'boom',
      kinds: ['web'],
      find: () => {
        throw new Error('cannot parse rules');
      },
    };
    expect(runFinders([boom], [WEB], new Map(), () => null)).toEqual({
      endpoints: [],
      failures: [
        {
          deployable: 'apps/web',
          finder: 'boom',
          error: 'cannot parse rules',
        },
      ],
    });
  });
});

describe('OpenAPI paths', () => {
  const API: Deployable = { id: 'apps/api', kind: 'service', markers: [] };
  const yaml = [
    'openapi: 3.0.3',
    'paths:',
    '  /members:',
    '    get: {}',
    '    post: {}',
    '    parameters: []',
    '  /members/{id}:',
    '    get: {}',
  ].join('\n');

  it('lists each path and HTTP method from openapi.yaml and openapi.json', () => {
    const tree: Record<string, string> = {
      'apps/api/openapi.yaml': yaml,
      'apps/api/v2/openapi.json': JSON.stringify({
        paths: { '/v2/ping': { head: {} } },
      }),
    };
    const found = openApiFinder.find({
      deployable: API,
      files: ['openapi.yaml', 'v2/openapi.json', 'README.md'],
      read: (rel) => tree[`apps/api/${rel}`] ?? null,
      fail: noFail,
    });
    expect(found).toEqual([
      { method: 'GET', path: '/members', source: 'openapi.yaml' },
      { method: 'POST', path: '/members', source: 'openapi.yaml' },
      { method: 'GET', path: '/members/{id}', source: 'openapi.yaml' },
      { method: 'HEAD', path: '/v2/ping', source: 'v2/openapi.json' },
    ]);
  });

  it('reports a document without paths or that does not parse through fail, naming the file', () => {
    const failed = (text: string): string[] => {
      const out: string[] = [];
      const found = openApiFinder.find({
        deployable: API,
        files: ['openapi.json'],
        read: () => text,
        fail: (e) => out.push(e),
      });
      expect(found).toEqual([]);
      return out;
    };
    expect(failed('{"openapi": "3.0.3"}')).toEqual([
      'openapi.json: no "paths" object',
    ]);
    expect(failed('{not json')).toEqual([
      expect.stringMatching(/^openapi\.json: /),
    ]);
  });

  it('names a JSON or YAML parse failure without quoting the spec (#2000)', () => {
    const failed = (file: string, text: string): string[] => {
      const out: string[] = [];
      openApiFinder.find({
        deployable: API,
        files: [file],
        read: () => text,
        fail: (e) => out.push(e),
      });
      return out;
    };
    const json = failed('openapi.json', '{"paths": evil\u001b[2J}');
    expect(json).toEqual([
      expect.stringMatching(/^openapi\.json: not valid JSON: SyntaxError/),
    ]);
    const yaml = failed('openapi.yaml', 'paths:\n  a: [evil\u001b[2J\n');
    expect(yaml).toEqual([
      expect.stringMatching(/^openapi\.yaml: not valid YAML at line \d+$/),
    ]);
    expect([...json, ...yaml].join('\n')).not.toContain('evil');
  });

  it('records a $ref path item as a failure naming the file and path, keeping the other paths', () => {
    const out: string[] = [];
    const found = openApiFinder.find({
      deployable: API,
      files: ['openapi.json'],
      read: () =>
        JSON.stringify({
          paths: {
            '/members': { get: {} },
            '/members/{id}': { $ref: '#/components/pathItems/Member' },
          },
        }),
      fail: (e) => out.push(e),
    });
    expect(found).toEqual([
      { method: 'GET', path: '/members', source: 'openapi.json' },
    ]);
    expect(out).toEqual([
      'openapi.json: path "/members/{id}" is a $ref ("#/components/pathItems/Member"), which is not followed, so its methods are unknown',
    ]);
  });

  it('keeps the good files when one OpenAPI file is bad, recording that file as a failure (S6)', () => {
    const tree: Record<string, string> = {
      'apps/api/openapi.yaml': yaml,
      'apps/api/v2/openapi.json': '{not json',
      'apps/api/v3/openapi.json': '{"openapi": "3.0.3"}',
    };
    const r = runFinders(
      [openApiFinder],
      [API],
      new Map([
        ['apps/api', ['openapi.yaml', 'v2/openapi.json', 'v3/openapi.json']],
      ]),
      (rel) => tree[rel] ?? null,
    );
    expect(r.endpoints.map((e) => `${e.method} ${e.path} ${e.source}`)).toEqual(
      [
        'GET /members apps/api/openapi.yaml',
        'POST /members apps/api/openapi.yaml',
        'GET /members/{id} apps/api/openapi.yaml',
      ],
    );
    expect(r.failures).toHaveLength(2);
    expect(r.failures[0]).toMatchObject({
      deployable: 'apps/api',
      finder: 'openapi',
    });
    expect(r.failures[0]?.error).toMatch(/^v2\/openapi\.json: /);
    expect(r.failures[1]).toEqual({
      deployable: 'apps/api',
      finder: 'openapi',
      error: 'v3/openapi.json: no "paths" object',
    });
  });

  it('is a core finder', () => {
    expect(CORE_FINDERS.map((f) => f.name)).toEqual([
      'nextjs-routes',
      'openapi',
    ]);
  });
});
