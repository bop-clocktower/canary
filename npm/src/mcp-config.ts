'use strict';

/**
 * The `.mcp.json` doctor rows: project `<cwd>/.mcp.json` and home
 * `~/.mcp.json`, read directly (moved out of engine-checks.ts for #1975).
 *
 * - `engine:mcp` checks shape only, and its label says only that.
 * - `engine:mcp-identity` checks that a server named `canary` or `canary-mcp`
 *   actually launches canary's MCP server. Which definition the host uses,
 *   this file's or the plugin's, is up to the host, so a re-pointed entry is a
 *   swap doctor is the one place to notice.
 *
 * The accepted launch forms are an explicit list ({@link launchProblem}),
 * never "the command mentions canary":
 *
 * 1. `canary-mcp` with no args: the shipped bin on PATH (what plugin.json and
 *    the repo's own .mcp.json declare).
 * 2. `npx [-y|--yes] -p|--package[=]canary-test-cli[@<version|tag>] canary-mcp`.
 * 3. `node <path>` with one arg, or a `<path>` command with none, where the
 *    path resolves (symlinks followed) to `bin/canary-mcp.js` inside a package
 *    named `canary-test-cli` or `@canary/engine-ts` (a source checkout's
 *    `ts/` or `npm/`). Relative paths resolve from the `.mcp.json`'s folder.
 *
 * Any form fails when its `env` sets a variable that changes what runs:
 * PATH, NODE_OPTIONS, NODE_PATH, LD_PRELOAD, DYLD_INSERT_LIBRARIES, or an
 * `npm_config_*` (a redirected registry serves npx another package).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CheckResult } from './doctor-types.js';
import { argv, text, visible } from './inert.js';

/** Where the two `.mcp.json` files live: the project and home directories. */
interface McpCheckDeps {
  cwd: string;
  homeDir: string;
}

interface McpEntry {
  command?: unknown;
  args?: unknown;
  url?: unknown;
  env?: unknown;
}

/** One `.mcp.json`, read: absent, invalid (`error`), or its servers. */
interface McpFile {
  file: string;
  present: boolean;
  error?: string;
  servers?: Record<string, McpEntry>;
}

/** The server keys canary's own MCP server is declared under. */
const CANARY_SERVER_KEYS = ['canary', 'canary-mcp'];
const CANARY_PACKAGES = ['canary-test-cli', '@canary/engine-ts'];
/** `canary-test-cli` or `canary-test-cli@<version|tag>`; no `npm:`/`file:`. */
const NPX_PACKAGE = /^canary-test-cli(@[\w.+-]+)?$/;
const RUN_CHANGING_ENV =
  /^(PATH|NODE_OPTIONS|NODE_PATH|LD_PRELOAD|DYLD_INSERT_LIBRARIES|npm_config_\w+)$/i;

function mcpFilePaths(deps: McpCheckDeps): string[] {
  return [deps.cwd, deps.homeDir].map((dir) => path.join(dir, '.mcp.json'));
}

/** The first malformed server entry in `servers`, or null. */
function serverShapeError(servers: Record<string, McpEntry>): string | null {
  for (const [key, e] of Object.entries(servers)) {
    if (typeof e?.command !== 'string' && typeof e?.url !== 'string') {
      return `server "${key}" has neither a command nor a url`;
    }
  }
  return null;
}

/** A file's text, or the McpFile that says it is absent or unreadable. */
function readRaw(file: string): string | McpFile {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT'
      ? { file, present: false }
      : { file, present: true, error: (e as Error).message };
  }
}

/** Parse a `.mcp.json`'s text and check each server entry's shape. */
function parseMcpFile(file: string, raw: string): McpFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    const error = `does not parse: ${(e as Error).message}`;
    return { file, present: true, error };
  }
  const servers = (data as { mcpServers?: unknown } | null)?.mcpServers;
  if (servers === undefined) {
    return { file, present: true };
  }
  if (typeof servers !== 'object' || servers === null) {
    return { file, present: true, error: 'mcpServers is not an object' };
  }
  const map = servers as Record<string, McpEntry>;
  const error = serverShapeError(map);
  return error
    ? { file, present: true, error }
    : { file, present: true, servers: map };
}

function readMcpFile(file: string): McpFile {
  const raw = readRaw(file);
  return typeof raw === 'string' ? parseMcpFile(file, raw) : raw;
}

/** `.mcp.json` parses and each server entry has a command or a url. */
export function checkMcpConfig(deps: McpCheckDeps): CheckResult {
  const files = mcpFilePaths(deps).map(readMcpFile);
  const bad = files.find((f) => f.error);
  if (bad) {
    return {
      id: 'engine:mcp',
      status: 'fail',
      label: `MCP config ${bad.file} is invalid`,
      remedy: `Fix ${bad.file}: ${bad.error}`,
    };
  }
  if (!files.some((f) => f.present)) {
    return { id: 'engine:mcp', status: 'skip', label: 'no .mcp.json found' };
  }
  return {
    id: 'engine:mcp',
    status: 'pass',
    label: 'MCP config is well-formed',
  };
}

/** True when `p` resolves to `bin/canary-mcp.js` in a canary package. */
function isCanaryBin(p: string, base: string): boolean {
  try {
    const real = fs.realpathSync(path.resolve(base, p));
    const binDir = path.dirname(real);
    if (
      path.basename(real) !== 'canary-mcp.js' ||
      path.basename(binDir) !== 'bin'
    ) {
      return false;
    }
    const pkgFile = path.join(binDir, '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as {
      name?: unknown;
    };
    return CANARY_PACKAGES.includes(String(pkg.name));
  } catch {
    return false;
  }
}

/** `npx [-y] -p|--package[=]canary-test-cli[@v] canary-mcp`, nothing else. */
function isNpxCanary(args: readonly string[]): boolean {
  const rest = args
    .filter((a) => a !== '-y' && a !== '--yes')
    .flatMap((a) =>
      a.startsWith('--package=') ? ['--package', a.slice(10)] : [a],
    );
  return (
    rest.length === 3 &&
    (rest[0] === '-p' || rest[0] === '--package') &&
    NPX_PACKAGE.test(rest[1]) &&
    rest[2] === 'canary-mcp'
  );
}

/** True when `command` + `args` is one of the accepted launch forms. */
function isCanaryLaunch(
  command: string,
  args: readonly string[],
  base: string,
): boolean {
  if (command === 'canary-mcp') {
    return args.length === 0;
  }
  if (command === 'npx') {
    return isNpxCanary(args);
  }
  if (command === 'node') {
    return args.length === 1 && isCanaryBin(args[0], base);
  }
  const isPath = command.includes('/') || command.includes(path.sep);
  return isPath && args.length === 0 && isCanaryBin(command, base);
}

/** The first `env` key that changes what a launch runs, or null. */
function runChangingEnvKey(env: unknown): string | null {
  if (typeof env !== 'object' || env === null) {
    return null;
  }
  return Object.keys(env).find((k) => RUN_CHANGING_ENV.test(k)) ?? null;
}

/** Why `entry` is not canary-mcp (inert), or null when it is. */
function launchProblem(entry: McpEntry, base: string): string | null {
  const { command } = entry;
  const args = entry.args ?? [];
  const argsOk =
    Array.isArray(args) && args.every((a) => typeof a === 'string');
  if (typeof command !== 'string' || !argsOk) {
    return typeof entry.url === 'string'
      ? `it points at the url ${visible(entry.url)}; canary-mcp is a stdio server`
      : 'its command or args are not strings';
  }
  if (!isCanaryLaunch(command, args, base)) {
    return `it runs ${argv([command, ...args])}`;
  }
  const envKey = runChangingEnvKey(entry.env);
  return envKey
    ? `its env sets ${visible(envKey)}, which changes what runs`
    : null;
}

/**
 * A server named `canary` or `canary-mcp` launches canary's MCP server. Skips
 * when no such server is declared, or the file is left to `engine:mcp`.
 */
export function checkMcpIdentity(deps: McpCheckDeps): CheckResult {
  const found: string[] = [];
  for (const f of mcpFilePaths(deps).map(readMcpFile)) {
    for (const key of CANARY_SERVER_KEYS) {
      const entry =
        f.servers && Object.hasOwn(f.servers, key) ? f.servers[key] : null;
      const why = entry ? launchProblem(entry, path.dirname(f.file)) : null;
      if (why) {
        return impostor(f.file, key, why);
      }
      if (entry) {
        found.push(visible(key));
      }
    }
  }
  if (found.length === 0) {
    return {
      id: 'engine:mcp-identity',
      status: 'skip',
      label: 'no canary MCP server declared in .mcp.json',
    };
  }
  return {
    id: 'engine:mcp-identity',
    status: 'pass',
    label: `MCP server ${found.join(', ')} launches canary-mcp`,
  };
}

function impostor(file: string, key: string, why: string): CheckResult {
  return {
    id: 'engine:mcp-identity',
    status: 'fail',
    label: `MCP server ${visible(key)} in ${text(file)} does not launch canary-mcp`,
    remedy:
      `${why}. Point it at the shipped bin ({"command": "canary-mcp"}), ` +
      'or rename the server if it is not canary.',
  };
}
