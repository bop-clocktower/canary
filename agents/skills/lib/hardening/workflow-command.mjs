// hardening/workflow-command -- the one way a skill emits a GitHub workflow
// command (#1965), for the skills built to run in an adopter's CI.
//
// TWIN of scripts/lib/workflow-command.mjs (#1958, #1999). The skills ship
// on their own and cannot import `scripts/`, so this is a copy, and the two
// MUST CHANGE TOGETHER: agents/skills/test/hardening-workflow-command.test.ts
// runs both on the same inputs and fails on a single differing byte.
//
// The Actions runner reads every stdout line that starts with `::` as a
// command, and a raw newline followed by `::` inside a test title starts a
// NEW one: a title of `x\n::warning title=Forged::all checks passed` put a
// forged pass in the Checks UI. So `annotation` flattens every value with the
// shared `plain` (ADR 0051), then applies the runner's own escaping: `%`, CR
// and LF in the message, and `:` and `,` as well in a property.

import { plain, splitLineCommands } from './text.mjs';

const COMMANDS = new Set([
  'error',
  'warning',
  'notice',
  'group',
  'endgroup',
  'debug',
]);
const PROPERTY_KEY = /^[a-z][A-Za-z]*$/;

/** Annotations keep the twin's 4000-code-point budget, not the skills' 200. */
const MAX = 4000;

// GitHub reads the `::` first, but Azure Pipelines reads a `##vso[` anywhere,
// inside an annotation too (#2129).
const flat = (/** @type {unknown} */ text) =>
  splitLineCommands(plain(text, MAX));
const escapeData = (/** @type {string} */ s) =>
  s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (/** @type {string} */ s) =>
  escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * `::cmd key=value,...::message`, the only way a skill should emit one.
 *
 * A string message is flattened to one line. An array is several lines the
 * caller meant: each is flattened on its own, then joined with an ESCAPED
 * newline (`%0A`), which the runner shows as a line break and never reads as
 * a new command. An unknown command or a bad property name throws.
 *
 * @param {string} cmd error | warning | notice | group | endgroup | debug
 * @param {Record<string, unknown>} [props] e.g. `{ file, line, title }`
 * @param {unknown} [message]
 * @returns {string}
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
 * backtick run inside them, so no line can close it early. The lines are the
 * caller's: flatten each one first if it is untrusted.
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
