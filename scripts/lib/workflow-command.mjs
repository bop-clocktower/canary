// The one way a repo script emits a GitHub workflow command (#1958).
//
// The Actions runner reads every stdout and stderr line that starts with `::`
// as a command. Repository text reaches these lines — file names, harness
// issue messages, test titles, generator output — and a raw newline followed
// by `::` inside any of it starts a NEW command. A file named
// `src/a.ts\n::warning title=Forged::all checks passed` put a forged "all
// checks passed" in the Checks UI, which is what reviewers read. ESC, bidi and
// other invisible characters passed through as well.
//
// So nothing in `scripts/` builds `::cmd` by hand: it calls `annotation`,
// which flattens the text with `plain` and then applies the runner's own
// escaping. `ts/test/workflow-command-guard.test.ts` fails CI on a raw sink.
//
// `plain` is the shared character policy, agents/skills/lib/hardening/text.mjs
// (ADR 0051, #1906), imported rather than copied so a class added there
// reaches the CI annotations too (#1997). Only the default clamp is local:
// annotations keep a 4000-code-point budget instead of the skills' 200.
// `scripts/` may import skills-lib: it is not an arch layer, skills-lib
// imports nothing, and every job that runs these scripts has the full tree
// checked out (scripts/lib/demo-shop.mjs already imports skills-lib).
//
// CLI, for workflow shell steps that have no other safe way to do it:
//   node scripts/lib/workflow-command.mjs <cmd> [key=value ...] [-- message]

import {
  plain as sharedPlain,
  splitCommands,
  splitLineCommands,
} from '../../agents/skills/lib/hardening/text.mjs';
import { isMain } from './is-main.mjs';

const COMMANDS = new Set([
  'error',
  'warning',
  'notice',
  'group',
  'endgroup',
  'debug',
]);
const PROPERTY_KEY = /^[a-z][A-Za-z]*$/;

/** Default code-point budget; far above any message a script writes today. */
const MAX = 4000;

/**
 * Repository text made safe for one log or annotation line, by the shared
 * policy: ANSI stripped, controls spaced, format characters deleted,
 * whitespace collapsed, trimmed and clamped by code point.
 *
 * @param {unknown} text
 * @param {number} [max] code points kept, the `...` included
 */
export function plain(text, max = MAX) {
  return sharedPlain(text, max);
}

/**
 * `plain`, then the shared `splitCommands` (#2053): every `::` pair and
 * `##[` split, so the runner cannot read a `::cmd` or `##[cmd]` in the value,
 * wherever on its log line it lands. Use it for any repository text a script
 * prints, so no call site has to reason about position.
 *
 * @param {unknown} text
 * @param {number} [max] code points kept, the `...` included
 */
export function logLine(text, max = MAX) {
  return splitCommands(sharedPlain(text, max));
}

// GitHub reads the `::` first, but Azure Pipelines reads a `##vso[` anywhere,
// inside an annotation too (#2129).
const flat = (text) => splitLineCommands(plain(text));
const escapeData = (s) =>
  s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) =>
  escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * `::cmd key=value,...::message`, the only way a script should emit one.
 *
 * A string message is flattened to one line. An array is several lines the
 * caller meant: each is flattened on its own, then joined with an ESCAPED
 * newline (`%0A`), which the runner shows as a line break inside the message
 * and never reads as a new command.
 *
 * @param {string} cmd error | warning | notice | group | endgroup | debug
 * @param {Record<string, unknown>} [props] e.g. `{ title, file, line }`
 * @param {unknown} [message]
 */
export function annotation(cmd, props = {}, message = '') {
  if (!COMMANDS.has(cmd)) throw new TypeError(`unknown command ${cmd}`);
  const pairs = Object.entries(props).filter(([, v]) => v != null && v !== '');
  const bad = pairs.find(([k]) => !PROPERTY_KEY.test(k));
  if (bad) throw new TypeError(`bad property name ${bad[0]}`);
  const list = pairs
    .map(([k, v]) => `${k}=${escapeProperty(flat(v))}`)
    .join(',');
  const lines = Array.isArray(message) ? message : [message];
  const data = escapeData(lines.map(flat).join('\n'));
  return `::${cmd}${list ? ` ${list}` : ''}::${data}`;
}

/**
 * A Markdown code fence around `lines`, one backtick longer than the longest
 * backtick run inside them, so no line can close it early.
 *
 * @param {string[]} lines
 * @param {string} [info] the info string, e.g. `text`
 * @returns {string[]} the opening fence, the lines, the closing fence
 */
export function fence(lines, info = '') {
  const runs = lines.join('\n').match(/`+/g) ?? [];
  const longest = Math.max(2, ...runs.map((r) => r.length));
  const bar = '`'.repeat(longest + 1);
  return [`${bar}${info}`, ...lines, bar];
}

/** `<cmd> [key=value ...] [-- message]` → the annotation, or null. */
function fromArgv(argv) {
  const dash = argv.indexOf('--');
  const head = dash === -1 ? argv : argv.slice(0, dash);
  const message = dash === -1 ? '' : argv.slice(dash + 1).join(' ');
  const [cmd, ...pairs] = head;
  if (!COMMANDS.has(cmd) || !pairs.every((p) => p.includes('='))) return null;
  const props = Object.fromEntries(
    pairs.map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]),
  );
  try {
    return annotation(cmd, props, message);
  } catch {
    return null;
  }
}

if (isMain(import.meta.url)) {
  const line = fromArgv(process.argv.slice(2));
  if (line === null) {
    console.error(
      'usage: workflow-command.mjs <cmd> [key=value ...] [-- message]',
    );
    process.exit(2);
  }
  console.log(line);
}
