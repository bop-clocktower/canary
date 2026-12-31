// ci-log -- the last step before a skill CLI prints (#2129, CWE-117/150).
//
// A CI runner reads a job's log for commands. GitHub Actions takes `::cmd::`
// where it opens a line and `##[cmd]` anywhere; Azure Pipelines takes
// `##vso[area.event]` anywhere. So a file name or test title that holds one
// could fail a build, set a variable or forge an annotation. canary never
// prints either `##` form itself, so the whole output can be made inert here,
// once, instead of value by value. Only `annotation()` output
// (hardening/workflow-command.mjs) must NOT pass through: it is a command on
// purpose.
//
// `hardening/text.mjs#splitLineCommands` owns what counts as a command. This
// is not the character policy: a value still needs `plain`, `md` or `visible`
// where it is interpolated.

import { plain, splitLineCommands } from './hardening/text.mjs';
import { visible } from './hardening/visible.mjs';

// So a small command module takes both steps over one module edge.
export { plain };

/**
 * Text or Markdown of any number of lines, ready to print.
 *
 * @param {string} text
 * @returns {string}
 */
export const logText = splitLineCommands;

/**
 * A one-line diagnostic, usually `${PREFIX} ...`: every control and hidden
 * character is shown (`\x0a`), so a value cannot start a line of its own.
 *
 * @param {string} line
 * @returns {string}
 */
export const logNote = (line) => logText(visible(line, { quote: false }));

/**
 * A serialised JSON document, ready to print. The second `#` of a command is
 * written as its JSON escape, so `JSON.parse` gives the same value. A string
 * can hold no raw line break, so `::` never opens a line and stays as it is.
 * ts/src/util/ensure-ascii.ts does the same for the `canary` CLI.
 *
 * @param {string} json
 * @returns {string}
 */
export const logJson = (json) => json.replace(/##(?=\[|vso)/g, '#\\u0023');

/**
 * A report in the format the caller asked for, ready to print or write.
 *
 * @param {string} text the rendered report
 * @param {boolean} json whether `text` is a JSON document
 * @returns {string}
 */
export const logReport = (text, json) => (json ? logJson(text) : logText(text));
