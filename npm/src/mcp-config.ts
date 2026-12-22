'use strict';

/**
 * The `.mcp.json` doctor rows (project and home), moved out of
 * engine-checks.ts for #1975. `engine:mcp` checks shape only. `engine:mcp-identity`
 * checks that a server named `canary` or `canary-mcp` launches canary-mcp:
 * the host picks between this file and the plugin, so doctor is the one place
 * to notice a re-pointed entry. It fails closed: canary entries are inspected
 * whatever shape their siblings have, a file that is not JSON abstains, and
 * only the explicit forms in {@link isCanaryLaunch} pass. A `node`/path launch
 * must resolve to the running package's own bin, because a package.json that
 * claims a canary name can be planted. The entry must be pure stdio (a host may
 * prefer remote fields to the command), and its env is an allowlist
 * ({@link SAFE_ENV}), so a hijack vector nobody listed still fails.
 * docs/guides/doctor.md lists the accepted forms.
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

type McpEntry = Record<string, unknown>;

/** One `.mcp.json`, read: absent, invalid (`error`), and/or its servers. */
interface McpFile {
  file: string;
  present: boolean;
  /** Why `engine:mcp` fails this file; the servers may still be readable. */
  error?: string;
  servers?: Record<string, unknown>;
}

/** The server keys canary's own MCP server is declared under. */
const CANARY_SERVER_KEYS = ['canary', 'canary-mcp'];
/** `canary-test-cli` or `canary-test-cli@<version|tag>`; no `npm:`/`file:`. */
const NPX_PACKAGE = /^canary-test-cli(@[\w.+-]+)?$/;
/** Entry fields that point a host at a remote server instead of the command. */
const REMOTE_FIELDS = ['url', 'httpUrl', 'serverUrl', 'headers'];
/**
 * The only env keys a canary entry may set, listed literally: output and
 * flavour knobs. Every other CANARY_* key canary reads picks code, a path, a
 * remote endpoint, a credential or a gate input (the classification is in the
 * #1975 PR), and CLAUDE_PROJECT_DIR moves where canary operates.
 */
const SAFE_ENV = new Set([
  'CANARY_NO_FLAVOR',
  'CANARY_PERSONA',
  'NO_COLOR',
  'FORCE_COLOR',
]);

function mcpFilePaths(deps: McpCheckDeps): string[] {
  return [deps.cwd, deps.homeDir].map((dir) => path.join(dir, '.mcp.json'));
}

const isRecord = (v: unknown): v is McpEntry =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The first malformed server entry in `servers`, or null. */
function serverShapeError(servers: Record<string, unknown>): string | null {
  for (const [key, e] of Object.entries(servers)) {
    const entry = isRecord(e) ? e : {};
    if (typeof entry.command !== 'string' && typeof entry.url !== 'string') {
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

/** Parse a `.mcp.json`; the servers are kept even when one is malformed. */
function parseMcpFile(file: string, raw: string): McpFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    const error = `does not parse: ${(e as Error).message}`;
    return { file, present: true, error };
  }
  const servers = isRecord(data) ? data.mcpServers : undefined;
  if (servers === undefined) {
    return { file, present: true, servers: {} };
  }
  if (!isRecord(servers)) {
    return { file, present: true, error: 'mcpServers is not an object' };
  }
  const error = serverShapeError(servers) ?? undefined;
  return { file, present: true, error, servers };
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

/** True when `p` resolves to the running package's own `bin/canary-mcp.js`. */
function isOwnCanaryBin(p: string, base: string): boolean {
  try {
    const own = path.join(__dirname, '..', 'bin', 'canary-mcp.js');
    return fs.realpathSync(path.resolve(base, p)) === fs.realpathSync(own);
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
    return args.length === 1 && isOwnCanaryBin(args[0], base);
  }
  const isPath = command.includes('/') || command.includes(path.sep);
  return isPath && args.length === 0 && isOwnCanaryBin(command, base);
}

/** Why `entry` is not a pure stdio entry (inert), or null when it is. */
function remoteProblem(entry: McpEntry): string | null {
  const field = REMOTE_FIELDS.find((f) => Object.hasOwn(entry, f));
  if (field === 'headers') {
    return 'it also declares "headers", which only a remote server takes';
  }
  if (field) {
    return `it also declares the remote endpoint ${visible(field)}: ${visible(entry[field])}`;
  }
  const { type } = entry;
  return type === undefined || type === 'stdio'
    ? null
    : `its type is ${visible(type)}, not "stdio"`;
}

/** Why `entry`'s env could change what runs (inert), or null. */
function envProblem(env: unknown): string | null {
  if (env === undefined) {
    return null;
  }
  if (!isRecord(env)) {
    return 'its env is not an object';
  }
  const key = Object.keys(env).find((k) => !SAFE_ENV.has(k));
  return key === undefined
    ? null
    : `its env sets ${visible(key)}, which canary does not allow on its own server`;
}

/** Why `raw` is not canary-mcp (inert), or null when it is. */
function launchProblem(raw: unknown, base: string): string | null {
  if (!isRecord(raw)) {
    return 'the entry is not an object';
  }
  const remote = remoteProblem(raw);
  if (remote) {
    return remote;
  }
  const { command } = raw;
  const args = raw.args ?? [];
  if (
    typeof command !== 'string' ||
    !Array.isArray(args) ||
    !args.every((a) => typeof a === 'string')
  ) {
    return 'its command or args are not strings';
  }
  if (!isCanaryLaunch(command, args, base)) {
    return `it runs ${argv([command, ...args])}`;
  }
  return envProblem(raw.env);
}

/** What one file says about the canary entries. */
type FileVerdict =
  { fail: CheckResult } | { unverifiable: true } | { found: string[] };

function inspectFile(f: McpFile): FileVerdict {
  if (!f.present) {
    return { found: [] };
  }
  if (!f.servers) {
    return { unverifiable: true };
  }
  const found: string[] = [];
  for (const key of CANARY_SERVER_KEYS.filter((k) =>
    Object.hasOwn(f.servers!, k),
  )) {
    const why = launchProblem(f.servers[key], path.dirname(f.file));
    if (why) {
      return { fail: impostor(f.file, key, why) };
    }
    found.push(visible(key));
  }
  return { found };
}

/**
 * A server named `canary` or `canary-mcp` launches canary's MCP server.
 * Fails on any impostor; abstains when a file cannot be read as JSON.
 */
export function checkMcpIdentity(deps: McpCheckDeps): CheckResult {
  const files = mcpFilePaths(deps).map(readMcpFile);
  const verdicts = files.map(inspectFile);
  const failed = verdicts.find((v) => 'fail' in v);
  if (failed && 'fail' in failed) {
    return failed.fail;
  }
  const unread = files.filter((_, i) => 'unverifiable' in verdicts[i]);
  if (unread.length > 0) {
    return {
      id: 'engine:mcp-identity',
      status: 'skip',
      label: `cannot verify the canary MCP server: ${unread.map((f) => text(f.file)).join(', ')} is unreadable or not valid JSON`,
    };
  }
  const found = verdicts.flatMap((v) => ('found' in v ? v.found : []));
  return found.length === 0
    ? {
        id: 'engine:mcp-identity',
        status: 'skip',
        label: 'no canary MCP server declared in .mcp.json',
      }
    : {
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
