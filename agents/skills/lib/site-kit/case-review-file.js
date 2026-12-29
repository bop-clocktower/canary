// case-review-file -- the "Open a file" part of the review page: a chosen
// file to text, refusing what is too big to read, then to cases, with the
// column and layout choices and what the page says about the file (#1884
// phase 3, spec "Reading a CSV file").

import { choicesForm } from './case-review-choices.js';
import { readCases } from './case-review/cases.js';
import { plural, withoutExpectedLine } from './case-review/notes.js';
import { el } from './panel.js';

/** @import { Choices, Read } from '../case-review.types.d.mts' */

/**

 * @typedef {{ name: string, source: string, fallback: boolean }} Source
 * @typedef {{ source: Source | null, read: Read | null, problem: string | null }} Opened
 */

const MAX_BYTES = 20 * 1000 * 1000; // 20 MB, as the spec says

/**
 * Strict UTF-8, else Windows-1252, and whether it fell back.
 * @param {Uint8Array} bytes
 */
function decode(bytes) {
  try {
    // A byte order mark is dropped by the decoder itself.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, fallback: false };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      fallback: true,
    };
  }
}

/**
 * {name, source, fallback} or {problem}; never reads a file over the limit.
 *
 * @param {File} file
 * @returns {Promise<{ name?: string, source?: string, fallback?: boolean, problem?: string }>}
 */
export async function openFile(file) {
  if (file.size > MAX_BYTES)
    return {
      problem: `${file.name} is over 20 MB. Split it and open each part.`,
    };
  const { text, fallback } = decode(new Uint8Array(await file.arrayBuffer()));
  return { name: file.name, source: text, fallback };
}

/**
 * A labelled file input. The input is emptied after each choice, so choosing
 * the same file again still counts.
 *
 * @param {(file: File) => void} onFile
 */
export function fileControl(onFile) {
  const input = /** @type {HTMLInputElement} */ (
    el('input', { type: 'file', accept: '.csv,text/csv', id: 'case-file' })
  );
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) onFile(file);
  });
  return el(
    'p',
    {},
    el('label', { for: 'case-file' }, 'Open a CSV file '),
    input,
  );
}

const LAYOUT = { steps: 'one row per step', cases: 'one row per case' };

/**
 * What the page says about the opened file, before any note: a problem, the
 * fallback decoding, a column to choose, or what was read.
 *
 * @param {Opened} opened
 */
function fileLines({ source, read, problem }) {
  if (problem) return [problem];
  if (!source || !read) return [];
  const { name, fallback } = source;
  const lines = fallback
    ? [`${name} is not UTF-8, so it was read as Windows-1252.`]
    : [];
  if (read.missing)
    return [
      ...lines,
      `Choose which column holds the ${read.missing.join(' and ')} in ${name}. Its cases are reviewed once you do.`,
    ];
  const cases = plural(read.cases?.length ?? 0, 'case');
  const layout = LAYOUT[read.layout ?? 'cases'];
  lines.push(
    `${name}: ${cases} from ${plural(read.rows ?? 0, 'row')}, ${layout}.`,
  );
  if (read.withoutExpected) lines.push(withoutExpectedLine(name));
  return lines;
}

/**
 * Reads the opened text, with the person's choices if there are any.
 * @param {Opened} opened
 * @param {Choices} [choices]
 */
function readSource(opened, choices) {
  const { name, source } = /** @type {Source} */ (opened.source);
  const read = readCases(source, choices);
  opened.problem = read.problem ? `${name}: ${read.problem}` : null;
  opened.read = read.problem ? null : read;
}

/**
 * Shows the choices for `read` in `holder`, keeping the person's place.
 * @param {Element} holder
 * @param {Read | null} read
 * @param {(choices: Choices) => void} onChoose
 */
function showChoices(holder, read, onChoose) {
  const focused = document.activeElement?.id;
  holder.replaceChildren(
    ...(read?.headers ? [choicesForm(read, onChoose)] : []),
  );
  if (focused) document.getElementById(focused)?.focus();
}

/**
 * The "Open a file" part. `onChange()` runs whenever what was read changes;
 * `cases()` is the file's cases once they could be read, and `lines()` what
 * to say about the file. A file chosen later wins over one still being read.
 *
 * @param {() => void} onChange
 */
export function filePart(onChange) {
  /** @type {Opened} */
  const opened = { source: null, read: null, problem: null };
  const holder = el('div', { class: 'file-choices' });
  let ticket = 0;
  // The last read that worked: a choice that makes the file unreadable keeps
  // its controls, so the person can choose again without reopening the file.
  /** @type {Read | null} */
  let shown = null;
  /** @type {(choices?: Choices) => void} */
  const reread = (choices) => {
    readSource(opened, choices);
    shown = opened.read ?? (choices ? shown : null);
    showChoices(holder, shown, reread);
    onChange();
  };
  const onFile = async (/** @type {File} */ file) => {
    const mine = (ticket += 1);
    const { problem, ...source } = await openFile(file);
    if (mine !== ticket) return;
    opened.source = problem ? null : /** @type {Source} */ (source);
    if (opened.source) return reread();
    Object.assign(opened, { read: null, problem });
    shown = null;
    showChoices(holder, null, reread);
    return onChange();
  };
  return {
    node: el('div', {}, fileControl(onFile), holder),
    cases: () => (opened.read?.cases ? opened.read : null),
    lines: () => fileLines(opened),
  };
}
