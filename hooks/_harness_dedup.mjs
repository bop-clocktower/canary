// Shared dedup guard for canary's NON-BLOCKING plugin hooks (#309, #1974).
//
// Canary ships hooks (wired via `.claude-plugin/hooks.json`) that overlap with
// harness's JS hooks. `pre-compact-state` (a snapshot) and `quality-gate` (a
// ruff warning) stand down when their harness counterpart is demonstrably
// WIRED, so the work runs once.
//
// The BLOCKING hooks, `block-no-verify` and `protect-config`, never stand down
// and do not use this module (#1974). Everything checked here lives in the
// project tree, so a settings entry plus a one-line no-op hook file passes it.
// That cannot prove a trusted enforcement path exists, and anyone who can write
// `.claude/settings.json` controls the hooks anyway. For a blocker the trade is
// lopsided: a doubled BLOCKED message is harmless, a missing one is the bug.
// For the two hooks here a decoy only costs a missing snapshot or warning.
//
// "Wired" is NOT "a file exists under .harness/hooks/" (#1974: one empty file
// switched off the --no-verify blocker). All of these must hold:
//   1. `.claude/settings.json` or `.claude/settings.local.json` in the project
//      registers a `command` hook referencing `.harness/hooks/<name>`, under
//      the counterpart's event, with a matcher covering every tool it guards.
//      This is exactly what `harness hooks init` / `hooks add` write.
//   2. `disableAllHooks` is not on (settings.local.json overrides settings.json).
//   3. `.harness/hooks/<name>` exists and is non-empty. Harness's own command
//      exits 0 silently when the file is missing (`[ -f "$f" ] || exit 0`).
// Missing or malformed settings mean "not wired", never a crash.
//
// Fail-safe choice: wiring that cannot be verified from the project runs
// canary's hook. The harness Claude Code plugin (`harness-claude`) wires its
// hooks from `${CLAUDE_PLUGIN_ROOT}/.harness/hooks/` in the plugin's own
// hooks.json, and user-level settings live outside the project. Neither is
// read here, so both run twice. A duplicate is the safe failure.
//
// Claude Code runs hooks with the project root as cwd, so `process.cwd()` is
// the right anchor.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';

// The event and the tools each harness counterpart must cover to stand in for
// the canary hook. PreCompact matchers are `manual` / `auto`.
const COUNTERPARTS = {
  'quality-warner.js': { event: 'PostToolUse', tools: ['Edit', 'Write'] },
  'pre-compact-state.js': { event: 'PreCompact', tools: ['manual', 'auto'] },
};

// Highest precedence first: settings.local.json overrides settings.json.
const SETTINGS_FILES = ['settings.local.json', 'settings.json'];

const isObject = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function readSettings(root, file) {
  try {
    const parsed = JSON.parse(
      readFileSync(resolve(root, '.claude', file), 'utf-8'),
    );
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function nonEmptyFile(p) {
  try {
    const s = statSync(p);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
}

/** Claude Code matcher semantics: empty / `*` match all, else an anchored regex. */
function matcherCovers(matcher, tools) {
  if (matcher === undefined || matcher === '' || matcher === '*') return true;
  if (typeof matcher !== 'string') return false;
  try {
    const re = new RegExp(`^(?:${matcher})$`);
    return tools.every((t) => re.test(t));
  } catch {
    return false;
  }
}

/** A command referencing `.harness/hooks/<name>` as a whole path segment. */
function referencesHook(command, name) {
  if (typeof command !== 'string') return false;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(?:^|[\\s"'=/\\\\])\\.harness[/\\\\]hooks[/\\\\]${esc}(?=$|[\\s"';&|)])`,
  );
  return re.test(command);
}

function registers(settings, name, { event, tools }) {
  const entries = isObject(settings.hooks) ? settings.hooks[event] : undefined;
  if (!Array.isArray(entries)) return false;
  return entries.some(
    (e) =>
      isObject(e) &&
      matcherCovers(e.matcher, tools) &&
      Array.isArray(e.hooks) &&
      e.hooks.some(
        (h) =>
          isObject(h) &&
          h.type === 'command' &&
          referencesHook(h.command, name),
      ),
  );
}

/** The settings file that wires the harness counterpart, or null when it is not wired. */
function wiredIn(name, root) {
  const spec = COUNTERPARTS[name];
  if (!spec || !nonEmptyFile(resolve(root, '.harness', 'hooks', name)))
    return null;
  const all = SETTINGS_FILES.map((f) => [f, readSettings(root, f)]);
  const disable = all
    .map(([, s]) => s?.disableAllHooks)
    .find((v) => typeof v === 'boolean');
  if (disable === true) return null;
  const hit = all.find(([, s]) => s && registers(s, name, spec));
  return hit ? hit[0] : null;
}

/**
 * True, after printing one stderr line naming the harness hook handed over to,
 * when that counterpart is wired in this project. Otherwise false and silent.
 */
export function standDownFor(jsBasename, cwd) {
  const file = wiredIn(jsBasename, cwd ?? process.cwd());
  if (!file) return false;
  const self = basename(process.argv[1] ?? 'canary hook');
  process.stderr.write(
    `[canary] ${self}: standing down for harness's .harness/hooks/${jsBasename}` +
      ` (wired in .claude/${file}, #309)\n`,
  );
  return true;
}

/** True when a standalone ruff config file exists in this project. */
export function ruffConfigPresent(cwd) {
  const root = cwd ?? process.cwd();
  const isFile = (name) => {
    const p = resolve(root, name);
    return existsSync(p) && statSync(p).isFile();
  };
  return isFile('.ruff.toml') || isFile('ruff.toml');
}
