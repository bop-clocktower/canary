// ties -- how katana relates a test file to a critical area (#1242, #1253).
//
// Pure predicates over a test (an index entry {rel, names, imports, mocks}, or a
// deletion {file, was, name} read through the run scope) and an area context from
// areas.mjs. alarm.mjs grades deletions with them; the not-assessed report
// uses the same ones, so "tied", "covers" and "related" mean one thing.

import { coveringSymbol, CRITICAL_RISK, nameCovers } from './areas.mjs';
import { importKind } from './imports.mjs';
import {
  dirsOf,
  inRootTestDir,
  isNear,
  isStronglyNear,
  ownsTest,
  significantDirs,
} from './nearby.mjs';
import { oldPath } from './testindex.mjs';

/**
 * Does this file replace the area with a mock, so that its tests never run it
 * (#1333)? Mocking only the barrel leaves a direct import of the area real.
 */
function mocksArea(e, ctx) {
  const kind = importKind(e.mocks, ctx);
  if (kind === 'barrel') return importKind(e.imports, ctx) !== 'direct';
  return kind === 'direct';
}

/**
 * The mock that names the area's symbol from a module katana cannot tie to it
 * (`vi.mock('@pkg/api', () => ({ useGatekeeper }))`), or undefined. A module
 * itself named for the symbol (`./gatekeeper-client`) is another module.
 */
const mockNaming = (e, ctx) =>
  importKind(e.imports, ctx) === 'direct'
    ? undefined
    : e.mocks.find(
        (m) =>
          nameCovers(m.named, ctx.syms) &&
          !nameCovers(m.spec.split('/').pop(), ctx.syms),
      );

/**
 * Is this indexed test file still coverage of the area? It is when it has a
 * test and either imports the area's module, or is near the area and named for
 * it -- whatever its titles say -- or, failing both, is near (or imports the
 * area's directory) and a title names the area's symbol. A file that mocks the
 * area never is.
 */
export function covers(e, ctx) {
  if (!e.names.length || mocksArea(e, ctx)) return false;
  const kind = importKind(e.imports, ctx);
  if (kind === 'direct') return true;
  const near = isNear(e.rel, ctx);
  if (near && ownsTest(e.rel, ctx)) return true;
  return (
    (near || kind === 'barrel') && e.names.some((n) => nameCovers(n, ctx.syms))
  );
}

/**
 * Did the deleted test belong to the area? Its name alone is not enough
 * (#1242 review): the file must be near the area, be named for it, or have
 * imported it.
 */
const belongs = (deletion, ctx, scope) =>
  isNear(oldPath(deletion), ctx) ||
  ownsTest(oldPath(deletion), ctx) ||
  importKind(scope.importsOf(deletion), ctx) !== null;

/**
 * Did the deleted test's file mock the area before the diff (#1333)? null when
 * it may have: a mock is in sight, but the old file cannot be rebuilt.
 */
function wasMocked(deletion, ctx, scope) {
  const { sure, entries } = scope.before(deletion);
  if (!entries.some((e) => mocksArea(e, ctx))) return false;
  return sure ? true : null;
}

/** Named for the symbol and belonging to the area, or importing it directly. */
const linked = (deletion, ctx, scope) =>
  ctx.syms.size > 0 &&
  ((nameCovers(deletion.name, ctx.syms) && belongs(deletion, ctx, scope)) ||
    importKind(scope.importsOf(deletion), ctx) === 'direct');

/**
 * Is the deleted test tied to the area for certain? A behaviour title
 * ("creates a link ...") over a direct import is still the area's test (#1253),
 * but a test that mocked the area never covered it.
 */
export const tiedDeletion = (deletion, ctx, scope) =>
  linked(deletion, ctx, scope) && wasMocked(deletion, ctx, scope) === false;

/** Tied to the area, unless its file mocked it, which cannot be told. */
export const undecided = (deletion, ctx, scope) =>
  linked(deletion, ctx, scope) && wasMocked(deletion, ctx, scope) === null;

/** Why a related deletion is not tied to the area, for the evidence line. */
export function whyUntied(d, ctx, scope) {
  const mocked = wasMocked(d, ctx, scope);
  if (mocked === null) {
    return 'may have mocked it (the diff does not match the file on disk, or may not start at this base)';
  }
  return mocked ? 'mocked it' : 'neither imports it nor is named for it';
}

/**
 * Shares a significant directory with the area, or is near it -- or, for a
 * high-risk area only, sits in the root `test/`/`tests/` (#1255): a
 * single-package repo's integration tests live there and share no directory
 * with `src/<dir>/`. Lower-risk areas keep #1246's rule, so a root-tests
 * deletion cannot put every area at stake.
 */
export const related = (deletion, ctx) =>
  isNear(oldPath(deletion), ctx) ||
  dirsOf(oldPath(deletion)).some((d) => significantDirs(ctx.path).has(d)) ||
  (ctx.risk >= CRITICAL_RISK && inRootTestDir(oldPath(deletion)));

/**
 * Tied to the area for certain: imports its module, or is named for it and sits
 * in its own directory, its own test directory, or an exact mirror. A file
 * merely named for it elsewhere (`apps/web/.../engine-signal.test.tsx`) is not.
 */
const tiedToArea = (e, ctx) =>
  importKind(e.imports, ctx) === 'direct' ||
  (ownsTest(e.rel, ctx) && isStronglyNear(e.rel, ctx));

/** The first near test that names the symbol without being tied to the area. */
function untiedTitle(index, ctx) {
  for (const e of index) {
    if (!isNear(e.rel, ctx) || tiedToArea(e, ctx) || mocksArea(e, ctx))
      continue;
    const name = e.names.find((n) => nameCovers(n, ctx.syms));
    if (name === undefined) continue;
    return (
      `'${name}' in ${e.rel} matches '${coveringSymbol(name, ctx.syms)}' ` +
      `but neither imports ${ctx.path} nor is its own test file, so ` +
      `${ctx.path} always reads as covered; declare narrower symbols`
    );
  }
  return null;
}

/** Every test left on the area names it through a mock (#1333). */
function onlyMocked(index, ctx) {
  const left = index.filter((e) => covers(e, ctx));
  const mocks = left.map((e) => mockNaming(e, ctx));
  if (!left.length || mocks.includes(undefined)) return null;
  return (
    `${left[0].rel} mocks '${mocks[0].spec}', naming ` +
    `'${coveringSymbol(mocks[0].named, ctx.syms)}', and no remaining test ` +
    `imports ${ctx.path}, so katana cannot tell whether any test runs it; ` +
    'add a test that imports it'
  );
}

/** Why the area reads as covered without evidence that it is, or null. */
export const saturation = (index, ctx) =>
  untiedTitle(index, ctx) ?? onlyMocked(index, ctx);
