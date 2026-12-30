/** What a folder holds, in name order, each entry under the root it came from. */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Entry {
  name: string;
  path: string;
  /** The path from the root, which is what a note calls it. */
  shown: string;
}

const REPORT = /\.(json|xml)$/i;

export const rootEntry = (path: string): Entry => ({
  name: '',
  path,
  shown: '',
});

const inside = (dir: Entry, name: string): Entry => ({
  name,
  path: join(dir.path, name),
  shown: join(dir.shown, name),
});

const entriesIn = (dir: Entry) =>
  readdirSync(dir.path, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );

export const foldersIn = (dir: Entry): Entry[] =>
  entriesIn(dir)
    .filter((e) => e.isDirectory())
    .map((e) => inside(dir, e.name));

export const reportsIn = (dir: Entry): Entry[] =>
  entriesIn(dir)
    .filter((e) => e.isFile() && REPORT.test(e.name))
    .map((e) => inside(dir, e.name));

export const reportsUnder = (dir: Entry): Entry[] => [
  ...reportsIn(dir),
  ...foldersIn(dir).flatMap(reportsUnder),
];
