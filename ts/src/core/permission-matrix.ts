/**
 * Permission matrix (#857): a human-declared allow/deny grid, expanded across
 * every acting tenant x target tenant, rendered as server-direct API tests.
 *
 * The grid is declared, never inferred. Inferring expectations from current
 * behaviour would encode today's authz bugs as "expected". So a cell with no
 * declaration is `undeclared` -- counted and named, never allowed or denied by
 * default -- because a default is exactly where the cells nobody thought about
 * would hide.
 */

import { load } from 'js-yaml';

import {
  ENDPOINT,
  endpointProblem,
  invisibleProblem,
} from './permission-endpoint.js';

export type CellValue = 'allow' | 'deny' | 'own-tenant';
const VALUES: readonly string[] = ['allow', 'deny', 'own-tenant'];

export interface MatrixModel {
  roles: string[];
  tenants: string[];
  endpoints: Record<string, Record<string, unknown>>;
  /** Lookup endpoints whose denied cells also get an existence-oracle probe. */
  existenceProbes: string[];
}

export interface Cell {
  endpoint: string;
  method: string;
  path: string;
  role: string;
  actingTenant: string;
  targetTenant: string;
  expect: 'allow' | 'deny' | 'undeclared';
}

/**
 * A model the author must fix, as opposed to a bug in canary (#2054). The CLI
 * matches on `name` (exit 2, usage), so this class needs no export; anything
 * else that escapes `parseMatrix` still surfaces as a crash.
 */
class ModelError extends Error {
  override name = 'PermissionMatrixModelError';
}

function stringList(v: unknown, key: string): string[] {
  if (
    !Array.isArray(v) ||
    v.length === 0 ||
    !v.every((x) => typeof x === 'string')
  ) {
    throw new ModelError(`model needs a non-empty "${key}" list of names`);
  }
  for (const name of v as string[]) {
    const problem = invisibleProblem(key.replace(/s$/, ''), name);
    if (problem !== null) throw new ModelError(problem);
  }
  return v as string[];
}

export function parseMatrix(text: string): MatrixModel {
  const raw = (load(text) ?? {}) as Record<string, unknown>;
  const roles = stringList(raw['roles'], 'roles');
  const tenants = stringList(raw['tenants'], 'tenants');
  const endpoints = raw['endpoints'];
  if (
    endpoints === null ||
    typeof endpoints !== 'object' ||
    Array.isArray(endpoints)
  ) {
    throw new ModelError(
      'model needs an "endpoints" map of "METHOD /path" -> cells',
    );
  }
  for (const key of Object.keys(endpoints)) {
    const problem = endpointProblem(key);
    if (problem !== null) throw new ModelError(problem);
  }
  return {
    roles,
    tenants,
    endpoints: endpoints as Record<string, Record<string, unknown>>,
    existenceProbes: probeList(raw['existence_probes'], endpoints),
  };
}

/**
 * A probe on an undeclared endpoint is a model error, not a skip: the author
 * asked for a check, and quietly not running it would read as "no oracle".
 */
function probeList(v: unknown, endpoints: object): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) {
    throw new ModelError('"existence_probes" must be a list of "METHOD /path"');
  }
  for (const p of v as string[]) {
    if (!Object.hasOwn(endpoints, p)) {
      throw new ModelError(`existence probe "${p}" is not in endpoints`);
    }
  }
  return v as string[];
}

/** The declared value for one cell, or `null` (recorded in `undeclared`). */
function declaredValue(
  row: Record<string, unknown> | undefined,
  endpoint: string,
  role: string,
  undeclared: string[],
): CellValue | null {
  const declared = (row ?? {})[role];
  if (declared === undefined) {
    undeclared.push(`${endpoint} × ${role}`);
    return null;
  }
  if (typeof declared !== 'string' || !VALUES.includes(declared)) {
    undeclared.push(
      `${endpoint} × ${role} (unknown value "${String(declared)}")`,
    );
    return null;
  }
  return declared as CellValue;
}

function expectFor(
  value: CellValue | null,
  actingTenant: string,
  targetTenant: string,
): Cell['expect'] {
  if (value === null) return 'undeclared';
  if (value !== 'own-tenant') return value;
  return actingTenant === targetTenant ? 'allow' : 'deny';
}

export function expandMatrix(model: MatrixModel): {
  cells: Cell[];
  undeclared: string[];
} {
  const cells: Cell[] = [];
  const undeclared: string[] = [];
  const pairs = model.tenants.flatMap((a) =>
    model.tenants.map((t) => [a, t] as const),
  );
  for (const [endpoint, row] of Object.entries(model.endpoints)) {
    const [, method, path] = ENDPOINT.exec(endpoint)!;
    for (const role of model.roles) {
      const value = declaredValue(row, endpoint, role, undeclared);
      for (const [actingTenant, targetTenant] of pairs) {
        cells.push({
          endpoint,
          method: method!,
          path: path!,
          role,
          actingTenant,
          targetTenant,
          expect: expectFor(value, actingTenant, targetTenant),
        });
      }
    }
  }
  return { cells, undeclared };
}

/** Env-var-safe form of a role or tenant name. */
function envName(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

const HEADER = [
  '// Generated by `canary permission-matrix` (#857). Do not edit by hand:',
  '// change the declared model and regenerate.',
  '//',
  '// Credentials and fixtures come from the environment, never this file:',
  '//   CANARY_TOKEN_<ROLE>_<TENANT>  bearer token for that role in that tenant',
  '//   CANARY_ID_<TENANT>            a synthetic record owned by that tenant',
  "import { test, expect } from '@playwright/test';",
  '',
  'function env(name: string): string {',
  '  const v = process.env[name];',
  '  // A missing credential must fail, not skip: a skipped deny cell reads as',
  '  // "no leak" in the report.',
  '  if (!v) throw new Error(`${name} is not set`);',
  '  return v;',
  '}',
  '',
  'const DENIED = [401, 403, 404];',
  '',
];

const VERB: Record<Cell['expect'], string> = {
  allow: 'allowed',
  deny: 'denied',
  undeclared: 'UNDECLARED',
};

function renderCell(c: Cell): string[] {
  const title = JSON.stringify(
    `${c.role}@${c.actingTenant} -> ${c.targetTenant}: ${c.endpoint} is ${VERB[c.expect]}`,
  );
  if (c.expect === 'undeclared') {
    return [
      `test.fixme(${title}, () => {`,
      '  // UNDECLARED: the model has no expectation for this cell. Declare it.',
      '});',
      '',
    ];
  }
  return [
    `test(${title}, async ({ request }) => {`,
    `  const res = await request.fetch(\`${urlFor(c, targetId(c))}\`, {`,
    `    method: '${c.method}',`,
    `    headers: ${authHeader(c)},`,
    '  });',
    c.expect === 'allow'
      ? '  expect(res.status()).toBeLessThan(400);'
      : '  expect(DENIED).toContain(res.status());',
    '});',
    '',
  ];
}

function targetId(c: Cell): string {
  return `\${env('CANARY_ID_${envName(c.targetTenant)}')}`;
}

function urlFor(c: Cell, idExpr: string): string {
  return c.path.replace(/\{[^}]+\}/g, idExpr);
}

function authHeader(c: Cell): string {
  return `{ Authorization: \`Bearer \${env('CANARY_TOKEN_${envName(c.role)}_${envName(c.actingTenant)}')}\` }`;
}

// Emitted only when a probe exists, so a model without probes generates the
// same file it always did.
const SHAPE_HELPER = [
  '// Existence probes also need CANARY_ABSENT_ID: an id that exists in no',
  '// tenant, compared against each denied real record.',
  '//',
  '// What a caller can observe about a response body: sorted top-level keys',
  '// for a JSON object, otherwise the raw text. Values are deliberately not',
  '// compared -- two "not found" bodies may differ in a request id.',
  'async function shape(res: { text(): Promise<string> }): Promise<unknown> {',
  '  const text = await res.text();',
  '  try {',
  '    const body: unknown = JSON.parse(text);',
  "    return body !== null && typeof body === 'object' && !Array.isArray(body)",
  '      ? Object.keys(body).sort()',
  '      : typeof body;',
  '  } catch {',
  '    return text;',
  '  }',
  '}',
  '',
];

/**
 * A denied caller must get the same answer for a real record as for a
 * missing one; otherwise the endpoint confirms the record exists.
 */
function renderProbe(c: Cell): string[] {
  const title = JSON.stringify(
    `${c.role}@${c.actingTenant} -> ${c.targetTenant}: ${c.endpoint} existence is not revealed`,
  );
  const opts = `{ method: '${c.method}', headers: ${authHeader(c)} }`;
  return [
    `test(${title}, async ({ request }) => {`,
    `  const present = await request.fetch(\`${urlFor(c, targetId(c))}\`, ${opts});`,
    `  const absent = await request.fetch(\`${urlFor(c, "${env('CANARY_ABSENT_ID')}")}\`, ${opts});`,
    '  expect(absent.status()).toBe(present.status());',
    '  expect(await shape(absent)).toEqual(await shape(present));',
    '});',
    '',
  ];
}

/** Denied cells of probed endpoints: allowed callers may know a record exists. */
export function probedCells(cells: Cell[], existenceProbes: string[]): Cell[] {
  return cells.filter(
    (c) => c.expect === 'deny' && existenceProbes.includes(c.endpoint),
  );
}

export function renderPlaywright(
  cells: Cell[],
  existenceProbes: string[] = [],
): string {
  const probed = probedCells(cells, existenceProbes);
  return [
    ...HEADER,
    ...(probed.length > 0 ? SHAPE_HELPER : []),
    ...cells.flatMap(renderCell),
    ...probed.flatMap(renderProbe),
  ].join('\n');
}
