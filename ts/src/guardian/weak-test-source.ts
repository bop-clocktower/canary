/**
 * The text `weak-test` judges: a test file's lines as the diff shows them or as
 * the disk holds them, and which of those lines sit inside a multi-line string.
 */

import { readFileSync } from 'node:fs';

import { walkDiff } from './pr-check.js';
import { blankMultilineInteriors } from '../core/string-literals.js';

/** New-side lines, the ADDED line numbers, and `eof` when the whole file is known. */
export interface VisibleFile {
  text: Map<number, string>;
  added: Set<number>;
  eof: number | null;
}

const NEW_FILE_RE = /^--- \/dev\/null\r?\n\+\+\+ b\/(.+?)\r?$/gm;

export function visibleLinesByPath(diffText: string): Map<string, VisibleFile> {
  const files = new Map<string, VisibleFile>();
  walkDiff(diffText, (line) => {
    let file = files.get(line.path);
    if (!file) {
      file = { text: new Map(), added: new Set(), eof: null };
      files.set(line.path, file);
    }
    file.text.set(line.lineno, line.text);
    if (line.added) file.added.add(line.lineno);
  });
  for (const m of diffText.matchAll(NEW_FILE_RE)) {
    const file = files.get(m[1]!);
    if (file) file.eof = Math.max(...file.text.keys());
  }
  return files;
}

/** The file's own text under `root`, or `null` when it cannot be read. */
export function fileAtRoot(root: string, path: string): VisibleFile | null {
  try {
    const lines = readFileSync(`${root}/${path}`, 'utf-8').split(/\r?\n/);
    const text = new Map(lines.map((t, i): [number, string] => [i + 1, t]));
    return { text, added: new Set(), eof: lines.length };
  } catch {
    return null;
  }
}

/**
 * The lines that sit wholly inside a multi-line string, so a `test(` there is
 * sample text (#2150). It needs the whole file: the diff when it adds the file,
 * else the file on disk when it agrees with every line the diff adds. Without
 * either, no line is skipped.
 */
export function linesInStrings(
  file: VisibleFile,
  disk: VisibleFile | null,
  path: string,
): Set<number> {
  // Added lines only: the diff walk reads a phantom blank line past its end.
  const agrees = (whole: VisibleFile): boolean =>
    [...file.added].every((n) => whole.text.get(n) === file.text.get(n));
  const whole = file.eof !== null ? file : disk && agrees(disk) ? disk : null;
  if (whole?.eof == null) return new Set();
  const lines = Array.from(
    { length: whole.eof },
    (_, i) => whole.text.get(i + 1) ?? '',
  );
  const python = path.endsWith('.py');
  const code = blankMultilineInteriors(lines.join('\n'), { python, path });
  const inside = new Set<number>();
  code.split('\n').forEach((line, i) => {
    if (line.trim() === '' && lines[i]!.trim() !== '') inside.add(i + 1);
  });
  return inside;
}
