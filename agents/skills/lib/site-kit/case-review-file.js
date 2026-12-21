// case-review-file -- a chosen file to text, refusing what is too big to read
// (#1884 phase 3, spec "Reading a CSV file", step 1).

import { el } from './panel.js';

const MAX_BYTES = 20 * 1000 * 1000; // 20 MB, as the spec says

/** Strict UTF-8, else Windows-1252, and whether it fell back. */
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
