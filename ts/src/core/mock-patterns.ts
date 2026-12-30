/**
 * The calls and imports that mean a test file fakes something. The mock
 * check on `live` results reads them all; judomaster's suspect check builds
 * its own patterns on the two call sources.
 */
import { blankNonCode } from './string-literals.js';

export const JS_MOCK_CALL = String.raw`\b(?:vi|jest)\.(?:do)?[mM]ock\(`;
/** A bare `patch(` only: `requests.patch(url)` is an HTTP call. */
export const PY_PATCH_CALL = String.raw`(?:\b(?:mock\.patch|mocker\.patch|monkeypatch\.(?:setattr|delattr))|(?<![\w.])patch)\(`;

/** Playwright's, spelled the same in both languages. */
const FULFILL = /(?:\b\w+)?\.fulfill\s*\(/g;
const JS: readonly RegExp[] = [
  new RegExp(JS_MOCK_CALL, 'g'),
  FULFILL,
  /\brouteFromHAR\s*\(/g,
  /\b(?:from|import|require)\s*\(?\s*(['"])(msw|nock)(?:\/[\w./-]+)?\1/g,
];
const PY: readonly RegExp[] = [
  new RegExp(PY_PATCH_CALL, 'g'),
  /\b(?:mock|mocker)\.patch\.\w+\(/g,
  /(?<![\w.])patch\.\w+\(/g,
  /(?<=^[ \t]*)(?:import|from)[ \t]+(responses)\b/gm,
  /\brequests_mock\b/g,
  FULFILL,
  /\broute_from_har\s*\(/g,
];

const JS_FILE = /\.[cm]?[jt]sx?$/;

const patternsFor = (file: string): readonly RegExp[] | null =>
  file.endsWith('.py') ? PY : JS_FILE.test(file) ? JS : null;

/** False for a language with no patterns here: not checked, not clean. */
export const canFindMocks = (file: string): boolean =>
  patternsFor(file) !== null;

export interface MockFound {
  pattern: string;
  /** 1-based. */
  line: number;
}

/** `vi.mock(` reads `vi.mock`; an import reads as its package. */
const nameOf = (m: RegExpMatchArray): string =>
  m[2] ??
  (m[1] === undefined
    ? m[0].replace(/\.(?:object|dict|multiple)\(|\s*\($/, '')
    : m[1]);

/** The first mock in the file that is code, not a comment or a string. */
export function findMock(source: string, file: string): MockFound | null {
  const code = blankNonCode(source, {
    python: file.endsWith('.py'),
    path: file,
  });
  const hits = (patternsFor(file) ?? [])
    .flatMap((re) => [...source.matchAll(re)])
    // Blanking keeps length, so a hit that starts in code is unchanged there.
    .filter((m) => code[m.index] === source[m.index])
    .sort((a, b) => a.index - b.index);
  const first = hits[0];
  if (first === undefined) return null;
  return {
    pattern: nameOf(first),
    line: source.slice(0, first.index).split('\n').length,
  };
}
