/** Outlines a trace file: read the archive, rebuild its last DOM, mask it. */

import { readFileSync } from 'node:fs';

import { knownText, outline, type Outline } from './outline.js';
import { lastSnapshots } from './snapshots.js';
import { readZipEntries } from './zip.js';

export interface TraceOutline extends Outline {
  frames: number;
}

/** Literals of the files the caller vouches for. Throws if one is unreadable. */
export function readKnownText(files: string[]): ReadonlySet<string> {
  return knownText(files.map((f) => readFileSync(f, 'utf8')));
}

/** Throws when `path` is not a readable trace archive. */
export function outlineTrace(
  path: string,
  known: ReadonlySet<string>,
): TraceOutline {
  const frames = lastSnapshots(
    readZipEntries(readFileSync(path), (name) => name.endsWith('.trace')),
  );
  return { ...outline(frames, known), frames: frames.length };
}
