import { describe, expect, it } from 'vitest';

import {
  CORE_FINDERS,
  nextRouteFinder,
  openApiFinder,
  runFinders,
  type EndpointFinder,
} from '../src/coverage-map/endpoints.js';
import type { Deployable } from '../src/coverage-map/types.js';

const WEB: Deployable = { id: 'apps/web', kind: 'web', markers: [] };
const PKG: Deployable = { id: 'packages/ui', kind: 'package', markers: [] };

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
    });
    expect(found).toEqual([
      { method: 'GET', path: '/members', source: 'openapi.yaml' },
      { method: 'POST', path: '/members', source: 'openapi.yaml' },
      { method: 'GET', path: '/members/{id}', source: 'openapi.yaml' },
      { method: 'HEAD', path: '/v2/ping', source: 'v2/openapi.json' },
    ]);
  });

  it('throws, naming the file, for a document without paths or that does not parse', () => {
    const ctx = (text: string) => ({
      deployable: API,
      files: ['openapi.json'],
      read: () => text,
    });
    expect(() => openApiFinder.find(ctx('{"openapi": "3.0.3"}'))).toThrow(
      /^openapi\.json: no "paths" object$/,
    );
    expect(() => openApiFinder.find(ctx('{not json'))).toThrow(
      /^openapi\.json: /,
    );
  });

  it('is a core finder', () => {
    expect(CORE_FINDERS.map((f) => f.name)).toEqual([
      'nextjs-routes',
      'openapi',
    ]);
  });
});
