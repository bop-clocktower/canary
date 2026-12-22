/**
 * Canary MCP server - exposes Canary intelligence tools to Claude Code.
 *
 * Registers six `canary__*` tools with the official MCP TypeScript SDK
 * (`@modelcontextprotocol/sdk`) via `McpServer.registerTool` over stdio.
 *
 * The internal implementation functions (`analyzeFileImpl`, ...) are exported
 * so unit tests can exercise them without a live MCP client. The thin tool
 * wrappers JSON-wrap the dict the impl returns, whose SHAPE is the MCP
 * contract; only hidden characters in its strings change (#2044, `mcpResult`).
 *
 * Python->TS nuances:
 *   - **AST-free function extraction.** Python `_extract_file_functions`
 *     `ast.walk`s a parsed module; there is no Python `ast` in TS, so
 *     {@link extractFileFunctions} reproduces the SAME name list via a careful
 *     source scan. For `.py` it blanks strings/comments (so a `def` inside a
 *     docstring never matches), collects `def`/`async def` names with their
 *     indentation depth and source order, then stable-sorts by
 *     `(indent, order)` - which reproduces `ast.walk`'s breadth-first ordering
 *     for `FunctionDef` nodes (top-level before nested, siblings in source
 *     order). For `.ts/.js` it applies the same two regexes as the Python
 *     original, functions first then const-arrows. A genuinely unparseable
 *     Python file yields best-effort names here rather than Python's `[]`
 *     (ast SyntaxError) - the documented cost of having no real parser.
 *   - **subprocess.** `_run_tests_impl` delegates to the already-ported
 *     {@link CanaryTestExecutor} (spawnSync, maxBuffer:Infinity).
 *   - **pathlib -> node:path/fs.** `Path(...).suffix` semantics are reproduced
 *     by {@link fileExtension} (empty for a trailing dot or dotfile).
 *   - **Python truthiness.** `target_dir or _WORKING_DIR` uses `||`. The served
 *     root itself deliberately diverges from Python - see
 *     {@link resolveServedRoot}.
 *   - **ensure_ascii.** Hand-built JSON returned to the MCP host is escaped via
 *     the shared {@link ensureAscii} (`util/ensure-ascii.ts`) so non-ASCII units
 *     emit `\uXXXX` (ASCII-safe JSON).
 *   - **splitlines.** `context_snippets` uses {@link splitLinesDropTrailing}, which drops
 *     a single trailing-newline empty tail exactly as `str.splitlines()` does.
 *   - File writes are LF + UTF-8 on every platform (matches the sibling ports).
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod';

import { DomainScanner } from './core/domain-scanner.js';
import {
  detectEnvironment,
  detectUserLevel,
} from './core/environment-detect.js';
import {
  effectivePersonaRegistry,
  personaToDict,
  resolvePersona,
} from './core/persona.js';
import { CanaryTestExecutor } from './core/executor.js';
import { FrameworkRegistry } from './core/framework-registry.js';
import { mcpResult } from './core/hardening/mcp.js';
import { HarnessMigrator } from './core/migrator.js';
import { findTestFiles, PatternMatcher } from './core/pattern-matcher.js';
import { Scaffolder } from './core/scaffolder.js';
import { ensureAscii } from './util/ensure-ascii.js';

// ---------------------------------------------------------------------------
// Module constants
// ---------------------------------------------------------------------------

const SERVER_NAME = 'canary';
const SERVER_VERSION = '0.1.0';

/**
 * The directory the server serves: every path argument is contained to it.
 *
 * Resolution order is `CANARY_PROJECT_ROOT` (explicit override), then
 * `CLAUDE_PROJECT_DIR` (the user's project, set by Claude Code), then `cwd`.
 * An empty-string variable counts as unset. The result is an absolute realpath
 * (falling back to the lexical absolute path when it does not exist yet).
 *
 * Deliberate divergence from the Python reference, which used
 * `os.environ.get("CLAUDE_PLUGIN_ROOT", os.getcwd())`: Claude Code sets
 * `CLAUDE_PLUGIN_ROOT` to the plugin's INSTALL directory, and a plugin-launched
 * server inherits it. Rooting there confines every tool to the plugin cache and
 * refuses every path in the user's project, so it is never consulted.
 *
 * Pure in its inputs (env object + cwd) so tests do not depend on load order.
 */
export function resolveServedRoot(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): string {
  const chosen = env['CANARY_PROJECT_ROOT'] || env['CLAUDE_PROJECT_DIR'] || cwd;
  const absolute = resolve(cwd, chosen);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

/** The served root, resolved once at startup. */
const WORKING_DIR = resolveServedRoot(process.env, process.cwd());

const CONFIG_FRAMEWORK_GLOBS: readonly (readonly [
  string,
  readonly string[],
])[] = [
  [
    'playwright',
    [
      'playwright.config.ts',
      'playwright.config.js',
      'playwright.config.mts',
      'playwright.config.mjs',
    ],
  ],
  [
    'vitest',
    [
      'vitest.config.ts',
      'vitest.config.js',
      'vitest.config.mts',
      'vitest.config.mjs',
    ],
  ],
  ['pytest', ['pytest.ini', 'pyproject.toml']],
];

const SUFFIX_FRAMEWORK: Record<string, string> = {
  '.ts': 'playwright',
  '.tsx': 'playwright',
  '.js': 'playwright',
  '.jsx': 'playwright',
  '.mjs': 'playwright',
  '.py': 'pytest',
};

// Cap test-file path list size to keep response payload reasonable.
const MAX_EXISTING_TESTS = 10;
// Cap file-local function extraction so a giant file doesn't dominate.
const MAX_FILE_FUNCTIONS = 20;

// ---------------------------------------------------------------------------
// Python-compatibility helpers
// ---------------------------------------------------------------------------

/**
 * Split like Python's `str.splitlines()` for the common line endings: splits on
 * `\r\n` / `\r` / `\n` and drops the single empty tail a trailing separator
 * would otherwise leave (so `"a\nb\n"` -> `["a", "b"]`, not `["a", "b", ""]`).
 */
function splitLinesDropTrailing(text: string): string[] {
  if (text === '') return [];
  const parts = text.split(/\r\n|\r|\n/);
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/**
 * Python `Path(name).suffix`: the last dotted extension, but empty when the dot
 * is the first character (`.gitignore`) or the last character (`foo.`).
 */
function fileExtension(name: string): string {
  const i = name.lastIndexOf('.');
  if (i > 0 && i < name.length - 1) return name.slice(i);
  return '';
}

/** Render a caught value the way Python's `str(e)` renders an exception. */
function errStr(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

// ---------------------------------------------------------------------------
// Framework / project detection helpers (Python module-level functions)
// ---------------------------------------------------------------------------

/**
 * Return `[framework, source]` where source indicates trust level (Python:
 * `_detect_framework_from_config`). Walks up from `projectRoot` checking for
 * canonical config files. `source` is one of `"config"` (config file found) or
 * `"unknown"` (no signal). `pyproject.toml` only counts when it actually
 * configures pytest (`[tool.pytest` present).
 */
/**
 * Match a single directory's canonical config files (Python: the inner loop of
 * `_detect_framework_from_config`). Returns `[framework, "config"]` on the first
 * hit, or `null`. `pyproject.toml` only counts when it configures pytest.
 */
function configFrameworkAt(dir: string): [string, string] | null {
  for (const [fw, globs] of CONFIG_FRAMEWORK_GLOBS) {
    for (const name of globs) {
      const candidate = join(dir, name);
      if (!existsSync(candidate)) continue;
      if (name !== 'pyproject.toml') return [fw, 'config'];
      // Confirm pyproject.toml actually configures pytest; otherwise keep
      // looking - pyproject alone is not enough to claim pytest.
      let text: string;
      try {
        text = readFileSync(candidate, 'utf-8');
      } catch {
        continue;
      }
      if (text.includes('[tool.pytest')) return [fw, 'config'];
    }
  }
  return null;
}

export function detectFrameworkFromConfig(
  projectRoot: string,
): [string, string] {
  let cur = resolve(projectRoot);
  // Walk up to filesystem root or .git boundary.
  for (;;) {
    const hit = configFrameworkAt(cur);
    if (hit) return hit;
    if (existsSync(join(cur, '.git'))) break;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return ['unknown', 'unknown'];
}

/**
 * Walk up from `filePath` to the nearest `.git` directory, else return the
 * file's parent (Python: `_project_root_for`). The project boundary is the
 * `.git` root, matching `canary skills list` and the overlay loader.
 */
export function projectRootFor(filePath: string): string {
  const start = dirname(resolve(filePath));
  let cur = start;
  for (;;) {
    if (existsSync(join(cur, '.git'))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return start;
    cur = parent;
  }
}

// ---------------------------------------------------------------------------
// File-local function extraction (Python: _extract_file_functions)
// ---------------------------------------------------------------------------

const TS_LIKE_SUFFIXES = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);

/**
 * Blank the interior of every Python string literal and comment, preserving
 * newlines and overall character positions. This neutralizes any `def ...` that
 * appears inside a docstring/string or after a `#`, so the line-based `def`
 * scan below only sees real statements - the guarantee Python's `ast` gives for
 * free. Line structure and indentation are untouched (code is copied verbatim),
 * so a matched `def` line keeps its true indentation depth.
 */
/** Blank a `#` comment through end-of-line. Returns the next scan index. */
function blankComment(src: string, start: number, out: string[]): number {
  let i = start;
  while (i < src.length && src[i] !== '\n') {
    out.push(' ');
    i++;
  }
  return i;
}

/** Blank one char, preserving a newline so line structure survives. */
function blankChar(ch: string, out: string[]): void {
  out.push(ch === '\n' ? '\n' : ' ');
}

/**
 * Blank a Python string literal starting at `start` (a quote char). Handles
 * single- and triple-quoted forms plus backslash escapes. Returns the index
 * just past the string (or end-of-input / newline for an unterminated
 * single-line string).
 */
function blankPyString(src: string, start: number, out: string[]): number {
  const q = src[start]!;
  const triple = src.substr(start, 3) === q + q + q;
  const delim = triple ? q + q + q : q;
  const dl = delim.length;
  const n = src.length;
  for (let k = 0; k < dl; k++) out.push(' ');
  let i = start + dl;
  while (i < n) {
    const c = src[i]!;
    if (c === '\\' && i + 1 < n) {
      blankChar(c, out);
      blankChar(src[i + 1]!, out);
      i += 2;
      continue;
    }
    if (!triple && c === '\n') break; // unterminated single-line string
    if (src.substr(i, dl) === delim) {
      for (let k = 0; k < dl; k++) out.push(' ');
      return i + dl;
    }
    blankChar(c, out);
    i++;
  }
  return i;
}

function blankPyStringsAndComments(src: string): string {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i]!;
    if (c === '#') {
      i = blankComment(src, i, out);
    } else if (c === '"' || c === "'") {
      i = blankPyString(src, i, out);
    } else {
      out.push(c);
      i++;
    }
  }
  return out.join('');
}

const PY_DEF_RE = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/;

/**
 * True iff `()`, `[]`, `{}` are balanced across `s` (with string/comment interiors
 * already blanked). Valid Python always balances these outside strings, so an
 * imbalance means the file would raise `SyntaxError` -- where Python's `ast.parse`
 * returns no functions. A cheap proxy for "parseable": it never rejects valid
 * Python (so it introduces no divergence), and it catches the common WIP case
 * (a mid-edit unclosed paren) so we return `[]` like Python did instead of
 * best-effort names. It does NOT catch every SyntaxError; see the note below.
 */
function bracketsBalanced(s: string): boolean {
  const close: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: string[] = [];
  for (const ch of s) {
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== close[ch]) return false;
    }
  }
  return stack.length === 0;
}

/**
 * Collect Python `def`/`async def` names approximating `ast.walk` order via a
 * stable sort of `(indentDepth, sourceOrder)`: a top-level def sorts before a
 * method/nested def, and same-indent defs keep source order. This reproduces the
 * breadth-first order `ast.walk` yields for consistently-indented modules (the
 * formatter norm) -- the verified common case.
 *
 * Accepted limitations vs a real parser (advisory `file_functions` field only,
 * not a machine contract): inconsistent indent WIDTHS across sibling blocks can
 * reorder (indent columns approximate AST depth); a non-ASCII identifier name is
 * missed (`\w` is ASCII); and a file that is unparseable in a way brackets still
 * balance yields best-effort names rather than Python's `[]`.
 */
function extractPyFunctions(text: string): string[] {
  // Join backslash-continued physical lines so a `def \\<newline>foo():` header
  // is seen as one logical line (Python's lexer does this).
  const joined = text.replace(/\\\n/g, '');
  const cleaned = blankPyStringsAndComments(joined);
  // Unbalanced brackets -> the module cannot parse -> Python's ast returns [].
  if (!bracketsBalanced(cleaned)) return [];
  const found: { indent: number; order: number; name: string }[] = [];
  let order = 0;
  for (const line of cleaned.split('\n')) {
    const m = PY_DEF_RE.exec(line);
    if (m) found.push({ indent: m[1]!.length, order, name: m[2]! });
    order++;
  }
  found.sort((a, b) => a.indent - b.indent || a.order - b.order);
  return found.map((d) => d.name);
}

const TS_FN_RE =
  /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm;
const TS_CONST_RE =
  /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/gm;

/**
 * Collect TS/JS `function name(` then `const name = (` names, matching the two
 * Python regexes and their order: all function declarations first (source
 * order), then all const-arrow declarations (source order).
 */
function extractTsFunctions(text: string): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(TS_FN_RE)) names.push(m[1]!);
  for (const m of text.matchAll(TS_CONST_RE)) names.push(m[1]!);
  return names;
}

/**
 * Best-effort file-local function extraction (Python:
 * `_extract_file_functions`). Falls back to an empty list on read failure.
 */
export function extractFileFunctions(filePath: string): string[] {
  const suffix = extname(filePath).toLowerCase();
  let text: string;
  try {
    text = readFileSync(filePath, 'utf-8');
  } catch {
    return [];
  }
  let names: string[] = [];
  if (suffix === '.py') {
    names = extractPyFunctions(text);
  } else if (TS_LIKE_SUFFIXES.has(suffix)) {
    names = extractTsFunctions(text);
  }
  // Dedupe preserving order, then cap.
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const nm of names) {
    if (!seen.has(nm)) {
      seen.add(nm);
      deduped.push(nm);
    }
  }
  return deduped.slice(0, MAX_FILE_FUNCTIONS);
}

/**
 * Return up to N existing test file paths relative to `projectRoot` (Python:
 * `_find_existing_tests`). Uses the pattern-matcher's discovery; returns an
 * empty list when nothing is found.
 */
export function findExistingTests(
  projectRoot: string,
  framework: string,
): string[] {
  const files = findTestFiles(projectRoot, framework, '');
  if (files.length === 0) return [];
  const out: string[] = [];
  for (const f of files.slice(0, MAX_EXISTING_TESTS)) {
    // Python `f.relative_to(project_root)` raises for a non-descendant and
    // falls back to the absolute path. The JS analog is a leading `..`
    // SEGMENT (or an absolute result across drives), not a `..` string
    // prefix: a root file named `..foo.test.ts` is a descendant (#1371).
    const rel = relative(projectRoot, f);
    const escapes =
      rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
    out.push(escapes ? f : rel);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tool implementation functions (Python: _*_impl)
// ---------------------------------------------------------------------------

/**
 * Python: `_analyze_file_impl`. The path is contained to `root` first: this
 * tool returns the file's leading lines, so an unconfined path is an arbitrary
 * file read. The project-root walk is clamped to `root` too, so a `.git` above
 * the served root never widens what gets scanned and reported.
 */
export function analyzeFileImpl(
  requestedPath: string,
  root: string = WORKING_DIR,
): Record<string, unknown> {
  const contained = containPath(requestedPath, root);
  if ('error' in contained) return contained;
  const filePath = contained.path;
  if (!existsSync(filePath)) {
    return { error: `file not found: ${requestedPath}` };
  }

  const walked = projectRootFor(filePath);
  const projectRoot =
    resolveInsideRoot(walked, root) === null ? resolve(root) : walked;
  const pattern = new PatternMatcher().scan(projectRoot);
  const domain = new DomainScanner().scan(projectRoot);

  // Framework detection: config files first, suffix as fallback.
  let [framework, frameworkSource] = detectFrameworkFromConfig(projectRoot);
  if (frameworkSource !== 'config') {
    const suffixFw = SUFFIX_FRAMEWORK[extname(filePath).toLowerCase()];
    if (suffixFw) {
      framework = suffixFw;
      frameworkSource = 'suffix';
    }
  }

  let contextSnippets: string[];
  try {
    contextSnippets = splitLinesDropTrailing(
      readFileSync(filePath, 'utf-8'),
    ).slice(0, 40);
  } catch {
    contextSnippets = [];
  }

  // Context-aware persona & environment detection (#341): attach the detected
  // BASE_URL, suite type, and SDET-vs-manual user level. The file under
  // analysis is itself an "open file" signal for the user-level heuristic.
  const detected = detectEnvironment(projectRoot, {
    openFiles: [filePath],
  });

  // Personas (#462) — and the consumer #341 never had. Detection shipped and
  // was read by nobody: the level was computed, attached here, and dropped.
  // Resolving it into a persona is what turns the signal into something a
  // skill can consult instead of re-inventing its own audience rules.
  //
  // The persona re-derives the user level WITHOUT the analyzed file, and that
  // is the whole point of the second call. `filePath` is this tool's argument,
  // not an observation of what the caller is working on, so counting it as
  // evidence about the person would let any `.ts` file in any project with a
  // package.json clear the two-independent-signal floor and declare the reader
  // a senior SDET. `environment` above keeps reporting it — that contract is
  // unchanged — and only the persona declines to count it.
  const [personaLevel, personaSignals, personaConfidence] = detectUserLevel(
    projectRoot,
    [],
  );

  // Both I/O decisions are made *here* rather than inside the resolver, which
  // is pure by design: reading the environment variable, and loading the
  // registry (shipped personas folded with every overlay's). `CANARY_PERSONA`
  // is the audience-depth axis and is unrelated to `canary doctor --audience`,
  // which tags which overlay checks run.
  const persona = personaToDict(
    resolvePersona({
      explicit: process.env['CANARY_PERSONA'] ?? null,
      detected: {
        level: personaLevel,
        confidence: personaConfidence,
        signals: personaSignals,
      },
      registry: effectivePersonaRegistry(),
    }),
  );
  const environment = detected.toDict();

  return {
    framework,
    framework_source: frameworkSource,
    test_type: framework === 'playwright' ? 'e2e' : 'api',
    imports: pattern.common_imports,
    // `functions` historically returned project-wide public functions from the
    // DomainScanner. Kept for backward compat; agents should prefer
    // `file_functions` for the target file's own definitions.
    functions: domain.functions.slice(0, 10),
    file_functions: extractFileFunctions(filePath),
    existing_tests: findExistingTests(projectRoot, framework),
    context_snippets: contextSnippets,
    environment,
    persona,
  };
}

/**
 * Resolve `candidate` against `root` and return it only if it stays inside.
 *
 * A tool argument arrives from the MCP host, so a path is untrusted input: an
 * absolute path, a `..` climb, or a symlinked parent directory would otherwise
 * let a caller reach outside the served project. Containment is therefore
 * checked *after* symlink resolution -- a textual `..`-and-absolute test looks
 * like a guard but cannot see a symlink, which is the gap this exists to close.
 *
 * `realpathSync` throws on a missing path, so the nearest existing ancestor is
 * resolved and the not-yet-created tail re-joined onto it. That is what lets a
 * write to a new file still be checked against the real location of the
 * directory it would be created in. Mirrors `resolveCliPath`
 * (`core/skill-registry.ts`), the guard already proven in this codebase.
 *
 * @returns the resolved absolute path, or `null` when it escapes `root`.
 */
function resolveInsideRoot(candidate: string, root: string): string | null {
  let realRoot: string;
  try {
    realRoot = realpathSync(resolve(root));
  } catch {
    return null;
  }

  const target = resolve(realRoot, candidate);
  // Walk up to the nearest ancestor that exists, remembering the tail.
  const tail: string[] = [];
  let probe = target;
  while (!existsSync(probe)) {
    const parent = dirname(probe);
    if (parent === probe) return null;
    tail.unshift(basename(probe));
    probe = parent;
  }

  let resolved: string;
  try {
    resolved = join(realpathSync(probe), ...tail);
  } catch {
    return null;
  }

  // A leading `..` SEGMENT escapes; a `..` name prefix (`..foo.test.ts`) is a
  // descendant and must be accepted (#1473).
  const rel = relative(realRoot, resolved);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return null;
  }
  return resolved;
}

/**
 * The single containment gate every path-taking MCP tool goes through.
 *
 * Returns the path the tool must then read, write, or execute -- `candidate`
 * resolved against `root` -- so the path that was checked is the path that is
 * used. (Checking against `root` but then acting on the raw argument would
 * resolve a relative path against the server's cwd instead: a different file
 * from the one approved.) Refused, with a message naming the reason, when the
 * argument escapes `root` by `..`, by an absolute path, or through a symlink,
 * or when it is option-shaped (leading `-`): a value that reaches a spawned
 * runner's argv must never be parseable as a flag.
 */
function containPath(
  candidate: string,
  root: string,
): { path: string } | { error: string } {
  if (candidate.startsWith('-')) {
    return {
      error: `path argument looks like a command-line option: ${candidate}`,
    };
  }
  if (resolveInsideRoot(candidate, root) === null) {
    return { error: `path escapes the project root: ${candidate}` };
  }
  return { path: resolve(root, candidate) };
}

/** Python: `_write_test_file_impl`. */
export function writeTestFileImpl(
  filePath: string,
  content: string,
  framework: string,
  root: string = WORKING_DIR,
): Record<string, unknown> {
  let outPath = filePath;
  if (fileExtension(basename(filePath)) === '') {
    const extMap: Record<string, string> = {
      playwright: '.spec.ts',
      vitest: '.test.ts',
      pytest: '.py',
      k6: '.js',
    };
    // Python `Path.with_suffix` on a suffix-less name appends the extension;
    // with no existing suffix to strip, that is a plain concatenation.
    outPath = filePath + (extMap[framework] ?? '.ts');
  }
  // Checked on the FINAL path, after the extension is inferred, and before the
  // first filesystem mutation -- `mkdirSync` below would otherwise create
  // directories outside the root even when the write itself were refused.
  const contained = containPath(outPath, root);
  if ('error' in contained) return contained;
  mkdirSync(dirname(contained.path), { recursive: true });
  writeFileSync(contained.path, content, 'utf-8');
  return { written_path: contained.path };
}

interface RunnerCounts {
  passed: number;
  failed: number;
  skipped: number;
  executed: number;
  errors: number;
  deselected: number;
  notRun: number;
}

interface RunCountsResult {
  passed: number | null;
  failed: number | null;
  skipped: number | null;
  executed: number | null;
  errors: number | null;
  abstained: boolean;
  abstention_reason: string | null;
  runner_error: boolean;
}

const LINE_BREAK_RE = /\r?\n/;
const COUNT_TOKEN_RE = /^(\d+)\s+([a-z ]+)$/;
const PYTEST_BANNER_RE = /^=+\s*|\s*=+$/g;
const PYTEST_DURATION_RE = /\s+in\s+\d+(?:\.\d+)?s(?:\s+\(\d+:\d{2}:\d{2}\))?$/;
const PYTEST_MULTI_RE = /^\d+ \w+,/;
const VITEST_TRAILER_RE = /^(?:Start at\s|Duration\s|Snapshots:?\s)/;
const VITEST_ERRORS_RE = /^Errors\s+(\d+) errors?$/;
const VITEST_NO_TESTS_RE = /^Tests\s+no tests$/;
const VITEST_TESTS_RE = /^Tests\s+(.+?)\s+\((\d+)\)$/;
const JEST_TRAILER_RE = /^(?:Snapshots:?\s|Time:\s|Ran all test suites\b)/;
const PLAYWRIGHT_TRAILER_RE =
  /^(?:To open last HTML report run:|npx playwright show-report)/;
const PLAYWRIGHT_DETAIL_RE = /^\s{4,}.*(?:\s›\s|:\d+:\d+)/;
const PLAYWRIGHT_STATUS_RE =
  /^(\d+\s+(?:passed|failed|skipped|interrupted|did not run|flaky))(?:\s+\([\d.hms ]+\))?$/;
const STANDALONE_ERRORS_RE = /^\s*Errors\s+(\d+) errors?\s*$/m;
const PYTEST_NO_TESTS_EXIT_CODE = 5;

const IGNORED_COUNT_LABELS = new Set([
  'total',
  'rerun',
  'reruns',
  'warning',
  'warnings',
]);

const COUNT_LABEL_KEYS = new Map<string, readonly (keyof RunnerCounts)[]>([
  ['passed', ['passed', 'executed']],
  ['failed', ['failed', 'executed']],
  ['flaky', ['executed']],
  ['xpassed', ['executed']],
  ['xfailed', ['executed']],
  ['skipped', ['skipped']],
  ['todo', ['skipped']],
  ['pending', ['skipped']],
  ['error', ['errors']],
  ['errors', ['errors']],
  ['interrupted', ['errors']],
  ['deselected', ['deselected']],
  ['did not run', ['notRun']],
]);

function emptyCounts(errors = 0): RunnerCounts {
  return {
    passed: 0,
    failed: 0,
    skipped: 0,
    executed: 0,
    errors,
    deselected: 0,
    notRun: 0,
  };
}

// Only accept a complete test summary. In particular, "Test Files 1 passed"
// and progress messages containing a count do not measure test execution.
function tally(tokens: string[], errors = 0): RunnerCounts | null {
  const result = emptyCounts(errors);
  let measured = false;
  for (const token of tokens) {
    const match = COUNT_TOKEN_RE.exec(token.trim());
    if (!match) return null;
    const n = Number(match[1]);
    if (!Number.isSafeInteger(n)) return null;
    const label = match[2]!;
    if (IGNORED_COUNT_LABELS.has(label)) continue;
    const fields = COUNT_LABEL_KEYS.get(label);
    if (!fields) return null;
    for (const field of fields) result[field] += n;
    measured = true;
  }
  return measured ? result : null;
}

// pytest, including the quiet and banner forms.
function parsePytestSummary(lines: readonly string[]): RunnerCounts | null {
  const last = lines.at(-1)!.trim();
  const body = last
    .replace(PYTEST_BANNER_RE, '')
    .replace(PYTEST_DURATION_RE, '');
  if (body === 'no tests ran') return emptyCounts();
  if (body !== last || PYTEST_MULTI_RE.test(last)) {
    return tally(body.split(','));
  }
  return null;
}

function parseVitestTestsRow(row: string, errors: number): RunnerCounts | null {
  if (VITEST_NO_TESTS_RE.test(row)) return emptyCounts(errors);
  const match = VITEST_TESTS_RE.exec(row);
  if (!match) return null;
  const counts = tally(match[1]!.split('|'), errors);
  if (!counts || counts.executed + counts.skipped !== Number(match[2])) {
    return null;
  }
  return counts;
}

function parseVitestSummary(lines: readonly string[]): RunnerCounts | null {
  let errors = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = lines[i]!.trim();
    if (!row || VITEST_TRAILER_RE.test(row)) continue;
    const errorRow = VITEST_ERRORS_RE.exec(row);
    if (errorRow) {
      errors = Number(errorRow[1]);
      continue;
    }
    return parseVitestTestsRow(row, errors);
  }
  return null;
}

function parseJestSummary(lines: readonly string[]): RunnerCounts | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = lines[i]!.trim();
    if (!row || JEST_TRAILER_RE.test(row)) continue;
    if (row.startsWith('Tests:')) return tally(row.slice(6).split(','));
    return null;
  }
  return null;
}

// Playwright can interleave failed test names with its multi-line status footer.
function parsePlaywrightSummary(lines: readonly string[]): RunnerCounts | null {
  const statuses: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    const row = line.trim();
    if (!row || PLAYWRIGHT_TRAILER_RE.test(row)) continue;
    if (PLAYWRIGHT_DETAIL_RE.test(line)) continue;
    const match = PLAYWRIGHT_STATUS_RE.exec(row);
    if (!match) break;
    statuses.push(match[1]!);
  }
  return statuses.length > 0 ? tally(statuses) : null;
}

const SUMMARY_PARSERS = [
  parsePytestSummary,
  parseVitestSummary,
  parseJestSummary,
  parsePlaywrightSummary,
] as const;

function summary(text: string): RunnerCounts | null {
  const lines = stripVTControlCharacters(text).trimEnd().split(LINE_BREAK_RE);
  for (const parse of SUMMARY_PARSERS) {
    const counts = parse(lines);
    if (counts) return counts;
  }
  return null;
}

function standaloneErrorCount(stdout: string, stderr: string): number | null {
  const combined = stripVTControlCharacters(`${stdout}\n${stderr}`);
  const match = STANDALONE_ERRORS_RE.exec(combined);
  return match ? Number(match[1]) : null;
}

function isRunnerError(counts: RunnerCounts, exitCode: number): boolean {
  if (counts.errors > 0) return true;
  if (exitCode === 0 || counts.failed > 0) return false;
  const pytestNoTests =
    exitCode === PYTEST_NO_TESTS_EXIT_CODE &&
    counts.executed === 0 &&
    counts.skipped === 0;
  return !pytestNoTests;
}

function formatAbstentionReason(counts: RunnerCounts): string {
  const reasons: string[] = [];
  if (counts.skipped > 0) reasons.push(`${counts.skipped} skipped`);
  if (counts.deselected > 0) reasons.push(`${counts.deselected} deselected`);
  if (counts.notRun > 0) reasons.push(`${counts.notRun} did not run`);
  const detail = reasons.join(', ') || 'no tests ran';
  return `0 tests executed (${detail})`;
}

function unmeasuredRunCounts(
  stdout: string,
  stderr: string,
  exitCode: number,
): RunCountsResult {
  const errors = standaloneErrorCount(stdout, stderr);
  const runnerError = Boolean(errors) || exitCode !== 0;
  return {
    passed: null,
    failed: null,
    skipped: null,
    executed: null,
    errors,
    abstained: false,
    abstention_reason: null,
    runner_error: runnerError,
  };
}

function runCounts(
  stdout: string,
  stderr: string,
  exitCode: number,
): RunCountsResult {
  const counts = summary(stdout) ?? summary(stderr);
  if (!counts) return unmeasuredRunCounts(stdout, stderr, exitCode);
  const runnerError = isRunnerError(counts, exitCode);
  const abstained = counts.executed === 0 && !runnerError;
  return {
    passed: counts.passed,
    failed: counts.failed,
    skipped: counts.skipped,
    executed: counts.executed,
    errors: counts.errors,
    abstained,
    abstention_reason: abstained ? formatAbstentionReason(counts) : null,
    runner_error: runnerError,
  };
}

/** Python: `_run_tests_impl`. */
export function runTestsImpl(
  requestedFile: string,
  root: string = WORKING_DIR,
): Record<string, unknown> {
  // The same containment the write path gets: this spawns a test runner over
  // the named file, so an unconfined path is arbitrary code execution, not
  // merely an arbitrary read. Refused before the executor is constructed, and
  // the runner receives the resolved absolute path, never the raw argument.
  const contained = containPath(requestedFile, root);
  if ('error' in contained) {
    return { ...runCounts('', '', 1), exit_code: 1, ...contained };
  }
  const testFile = contained.path;
  const suffix = extname(testFile).toLowerCase();
  const framework = suffix === '.py' ? 'pytest' : 'playwright';
  const executor = new CanaryTestExecutor();
  let exitCode: number;
  let stdout: string;
  let stderr: string;
  try {
    [exitCode, stdout, stderr] = executor.execute(testFile, framework);
  } catch (exc) {
    return { ...runCounts('', '', 1), output: errStr(exc), exit_code: 1 };
  }
  return {
    ...runCounts(stdout, stderr, exitCode),
    output: stdout + stderr,
    exit_code: exitCode,
  };
}

/** Python: `_init_suite_impl`. `targetDir` is contained to `root`. */
export function initSuiteImpl(
  framework: string,
  targetDir: string,
  root: string = WORKING_DIR,
): Record<string, unknown> {
  const contained = containPath(targetDir || root, root);
  if ('error' in contained) return contained;
  const scaffolder = new Scaffolder();
  const result = scaffolder.scaffold(framework, contained.path);
  const createdFiles = (result['created_files'] as string[]) ?? [];
  const createdDirs = (result['created_dirs'] as string[]) ?? [];
  const out: Record<string, unknown> = {
    files_created: [...createdFiles, ...createdDirs],
    framework,
    status: (result['status'] as string | undefined) ?? 'scaffolded',
  };
  if (result['status'] === 'unsupported') {
    // Degraded: no template - surface the actionable guidance rather than
    // implying an empty-but-successful scaffold.
    out['guidance'] = result['guidance'];
    out['execution_command'] = result['execution_command'];
  }
  return out;
}

/** Python: `_list_frameworks_impl`. */
export function listFrameworksImpl(): Record<string, unknown> {
  const registry = new FrameworkRegistry();
  const names = registry.getAllFrameworks().map((f) => f.name);
  // `frameworks` stays a name list for backward compatibility; `details`
  // additively exposes each framework's run-command (#357).
  return { frameworks: names, details: registry.summaries() };
}

/**
 * Python: `_migrate_impl`. `targetDir` is contained to `root` on dry-run as
 * well as apply: detection reads the target's config, and apply writes there.
 */
export function migrateImpl(
  targetDir: string,
  apply: boolean,
  root: string = WORKING_DIR,
): Record<string, unknown> {
  const contained = containPath(targetDir || root, root);
  if ('error' in contained) return contained;
  const projectDir = contained.path;
  const migrator = new HarnessMigrator();
  const ctx = migrator.detect(projectDir);
  if (!ctx.is_harness_project) {
    // #319 C: distinguish "config present but not a test project" from a
    // genuinely missing config.
    if (ctx.not_test_project_reason) {
      return { error: ctx.not_test_project_reason };
    }
    return { error: 'no harness.config.json found' };
  }
  const report = migrator.migrate(projectDir, { dryRun: !apply });
  if (report.dry_run) {
    return {
      framework: report.framework,
      files_created: [],
      files_skipped: [],
      manual_followups: report.manual_followups,
      dry_run: true,
    };
  }
  return {
    framework: report.framework,
    files_created: [...report.created_files, ...report.created_dirs],
    files_skipped: report.skipped_configs,
    manual_followups: report.manual_followups,
    dry_run: false,
  };
}

// ---------------------------------------------------------------------------
// MCP tool wrappers + registration
// ---------------------------------------------------------------------------

/** A single JSON-text tool result (mirrors FastMCP's dict-return handling). */
export type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: true;
};

const asText = (dict: Record<string, unknown>): ToolResult['content'] => [
  { type: 'text', text: ensureAscii(JSON.stringify(mcpResult(dict))) },
];

/**
 * An impl's dict as JSON text, every tool through `mcpResult` (#2044). A
 * throw is caught here too, or the SDK would send its raw message.
 */
function toToolResult(run: () => Record<string, unknown>): ToolResult {
  try {
    return { content: asText(run()) };
  } catch (err) {
    return { content: asText({ error: errStr(err) }), isError: true };
  }
}

/**
 * The load-bearing namespace invariant: every canary tool carries the
 * `canary__` prefix so it can never collide with a harness tool sharing the
 * session's MCP namespace. Exported for the registration regression test.
 */
export const CANARY_TOOL_NAMES = [
  'canary__analyze_file',
  'canary__write_test_file',
  'canary__run_tests',
  'canary__init_suite',
  'canary__list_frameworks',
  'canary__migrate',
] as const;

// Tool wrappers - each only JSON-wraps the dict its impl returns (Python: the
// thin `@mcp.tool()` functions). Exported for direct delegation tests.

export function analyzeFileTool(args: { file_path: string }): ToolResult {
  return toToolResult(() => analyzeFileImpl(args.file_path));
}

export function writeTestFileTool(args: {
  file_path: string;
  content: string;
  framework: string;
}): ToolResult {
  return toToolResult(() =>
    writeTestFileImpl(args.file_path, args.content, args.framework),
  );
}

export function runTestsTool(args: { test_file: string }): ToolResult {
  return toToolResult(() => runTestsImpl(args.test_file));
}

export function initSuiteTool(args: {
  framework: string;
  target_dir: string;
}): ToolResult {
  return toToolResult(() => initSuiteImpl(args.framework, args.target_dir));
}

export function listFrameworksTool(): ToolResult {
  return toToolResult(() => listFrameworksImpl());
}

export function migrateTool(args: {
  target_dir: string;
  apply: boolean;
}): ToolResult {
  return toToolResult(() => migrateImpl(args.target_dir, args.apply));
}

/**
 * Build the Canary MCP server and register all six `canary__*` tools (Python:
 * the module-level `mcp = FastMCP("canary")` plus the `@mcp.tool()`
 * registrations). Input schemas preserve the Python param names, types, and
 * defaults exactly.
 */
export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    'canary__analyze_file',
    {
      description:
        'Analyse a source file and return everything needed to write a test.',
      inputSchema: { file_path: z.string() },
    },
    analyzeFileTool,
  );

  server.registerTool(
    'canary__write_test_file',
    {
      description:
        'Write test content to file_path, creating parent directories as needed.',
      inputSchema: {
        file_path: z.string(),
        content: z.string(),
        framework: z.string(),
      },
    },
    writeTestFileTool,
  );

  server.registerTool(
    'canary__run_tests',
    {
      description:
        'Run a test file and return raw exit_code, output, and parsed runner counts (passed, failed, skipped, executed and errors). Unknown counts are null. Reports abstained with abstention_reason when zero tests executed, and runner_error on runner or collection errors, without raising.',
      inputSchema: { test_file: z.string() },
    },
    runTestsTool,
  );

  server.registerTool(
    'canary__init_suite',
    {
      description: 'Scaffold a test suite for framework in target_dir.',
      inputSchema: {
        framework: z.string(),
        target_dir: z.string().default(''),
      },
    },
    initSuiteTool,
  );

  server.registerTool(
    'canary__list_frameworks',
    {
      description:
        "Return all frameworks in Canary's bundled registry (data/frameworks/registry.json).",
    },
    listFrameworksTool,
  );

  server.registerTool(
    'canary__migrate',
    {
      description:
        'Migrate a harness-scaffolded project to Canary layout. Dry-run by default.',
      inputSchema: {
        target_dir: z.string().default(''),
        apply: z.boolean().default(false),
      },
    },
    migrateTool,
  );

  return server;
}

/**
 * Console-script entry point for `canary-mcp` (Python: `main()` calling
 * `mcp.run()`). Starts the server over stdio so it works against any installed
 * canary without depending on a checked-out source tree.
 */
export async function runStdio(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
