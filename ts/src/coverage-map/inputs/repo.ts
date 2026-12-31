/** The repo's files, how to read one, and the deployables found in them. */

import { readTextOrNull } from '../../core/fs-glob.js';
import { loadMarkers } from '../markers.js';
import { discover } from './discover.js';
import { listTreeFiles, type GitRunner } from './tree.js';

export function readRepo(root: string, git?: GitRunner) {
  const tree = listTreeFiles(root, git);
  const read = (rel: string): string | null => readTextOrNull(`${root}/${rel}`);
  return { tree, read, discovery: discover(tree.files, loadMarkers(), read) };
}
