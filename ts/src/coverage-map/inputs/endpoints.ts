/**
 * Endpoint finders (wildcat D13). Core lists Next.js route handlers and
 * OpenAPI paths for `web` and `service` deployables; an overlay adds
 * finders for runtimes core does not know through the same
 * `EndpointFinder` shape (overlay registration is P6). P1 lists and counts
 * endpoints; whether a test reaches each is graded in P3. A finder that
 * throws is recorded as a failure, so its endpoints read unknown, not absent.
 * A finder that reads several files reports a bad one through `fail` and
 * keeps the rest, so one broken spec does not hide its siblings.
 */
import { load as loadYaml } from 'js-yaml';

import { under } from './discover.js';
import { isObj, parseFailure } from '../json.js';
import type {
  Deployable,
  DeployableKind,
  Endpoint,
  FinderFailure,
  ReadFile,
} from '../types.js';

export interface FinderContext {
  deployable: Deployable;
  /** Files the deployable owns, relative to its directory. */
  files: readonly string[];
  /** Reads a path relative to the deployable's directory. */
  read: ReadFile;
  /** Records one failure (e.g. one unparseable file) without stopping the finder. */
  fail(error: string): void;
}

export type FoundEndpoint = Pick<Endpoint, 'method' | 'path' | 'source'>;

export interface EndpointFinder {
  name: string;
  kinds: readonly DeployableKind[];
  /** `source` relative to the deployable; may throw. */
  find(ctx: FinderContext): FoundEndpoint[];
}

const APP_ROUTE = /^(?:src\/)?app\/(?:(.*)\/)?route\.[cm]?[jt]sx?$/;
const PAGES_API = /^(?:src\/)?pages\/(api(?:\/.*)?)\.[cm]?[jt]sx?$/;
const HTTP_EXPORT =
  /export\s+(?:async\s+function|function|const|let)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

/** URL path of an app-router directory: route groups and @slots drop out. */
function appRoutePath(dir: string | undefined): string {
  const segs = (dir ?? '')
    .split('/')
    .filter((s) => s !== '' && !/^\(.*\)$/.test(s) && !s.startsWith('@'));
  return `/${segs.join('/')}`;
}

function appRoute(file: string, read: ReadFile): FoundEndpoint[] {
  const m = APP_ROUTE.exec(file);
  if (m === null) return [];
  const methods = [
    ...new Set(
      [...(read(file) ?? '').matchAll(HTTP_EXPORT)].map((x) => x[1] ?? ''),
    ),
  ];
  return (methods.length > 0 ? methods : ['*']).map((method) => ({
    method,
    path: appRoutePath(m[1]),
    source: file,
  }));
}

function pagesRoute(file: string): FoundEndpoint[] {
  const m = PAGES_API.exec(file);
  return m === null
    ? []
    : [
        {
          method: '*',
          path: `/${(m[1] ?? '').replace(/\/index$/, '')}`,
          source: file,
        },
      ];
}

export const nextRouteFinder: EndpointFinder = {
  name: 'nextjs-routes',
  kinds: ['web', 'service'],
  find: ({ files, read }) =>
    files.flatMap((f) => [...appRoute(f, read), ...pagesRoute(f)]),
};

const OPENAPI_FILE = /(^|\/)openapi\.(json|ya?ml)$/;
const HTTP_METHODS: ReadonlySet<string> = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

function parseSpec(file: string, text: string | null): unknown {
  if (text === null) throw new Error(`${file}: unreadable`);
  try {
    return file.endsWith('.json') ? JSON.parse(text) : loadYaml(text);
  } catch (e) {
    // #2004: a JSON or YAML parser message quotes the spec's own lines, so
    // only the kind of failure and where it is are kept.
    throw new Error(`${file}: ${parseFailure(file, e)}`);
  }
}

/**
 * A path item that is a `$ref` is not followed (no resolver at this
 * level), so its methods are unknown: it is reported through `fail`,
 * naming the file and path, rather than read as zero methods.
 */
function openApiPaths(
  file: string,
  read: ReadFile,
  fail: (error: string) => void,
): FoundEndpoint[] {
  const doc = parseSpec(file, read(file));
  const paths = isObj(doc) ? doc.paths : undefined;
  if (!isObj(paths)) throw new Error(`${file}: no "paths" object`);
  return Object.entries(paths).flatMap(([path, ops]) => {
    const item = isObj(ops) ? ops : {};
    if (typeof item.$ref === 'string') {
      fail(
        `${file}: path "${path}" is a $ref ("${item.$ref}"), which is not followed, so its methods are unknown`,
      );
    }
    return Object.keys(item)
      .filter((k) => HTTP_METHODS.has(k))
      .map((k) => ({ method: k.toUpperCase(), path, source: file }));
  });
}

export const openApiFinder: EndpointFinder = {
  name: 'openapi',
  kinds: ['web', 'service'],
  find: ({ files, read, fail }) =>
    files
      .filter((f) => OPENAPI_FILE.test(f))
      .flatMap((f) => {
        try {
          return openApiPaths(f, read, fail);
        } catch (e) {
          fail(e instanceof Error ? e.message : String(e));
          return [];
        }
      }),
};

export const CORE_FINDERS: readonly EndpointFinder[] = [
  nextRouteFinder,
  openApiFinder,
];

const sortKey = (e: Endpoint): string =>
  `${e.deployable} ${e.path} ${e.method}`;

export function runFinders(
  finders: readonly EndpointFinder[],
  deployables: readonly Deployable[],
  owned: ReadonlyMap<string, readonly string[]>,
  read: ReadFile,
): { endpoints: Endpoint[]; failures: FinderFailure[] } {
  const endpoints: Endpoint[] = [];
  const failures: FinderFailure[] = [];
  for (const d of deployables) {
    for (const finder of finders.filter((f) => f.kinds.includes(d.kind))) {
      const fail = (error: string): void => {
        failures.push({ deployable: d.id, finder: finder.name, error });
      };
      const ctx: FinderContext = {
        deployable: d,
        files: owned.get(d.id) ?? [],
        read: (rel) => read(under(d.id, rel)),
        fail,
      };
      try {
        for (const e of finder.find(ctx)) {
          endpoints.push({
            deployable: d.id,
            finder: finder.name,
            method: e.method,
            path: e.path,
            source: under(d.id, e.source),
          });
        }
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    }
  }
  endpoints.sort((a, b) =>
    sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0,
  );
  return { endpoints, failures };
}
