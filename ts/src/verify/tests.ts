/**
 * The tests that can prove a journey: API and end-to-end test files, placed
 * the way `canary coverage-map` places them.
 */
import { placeFile } from '../coverage-map/attribute.js';
import { isTestEvidence, runnerDepths } from '../coverage-map/depth.js';
import { ownerOf } from '../coverage-map/inputs/discover.js';
import {
  directoryPaths,
  unknownDeployables,
} from '../coverage-map/inputs/journeys.js';
import { readRepo } from '../coverage-map/inputs/repo.js';
import type { Journey, VerifyConfig } from './config.js';

export interface Tree {
  /** What the config names that isn't in the tree. */
  problems(config: VerifyConfig): string[];
  /** Each journey's tests, by journey id. */
  testsOf(journeys: readonly Journey[]): Map<string, string[]>;
}

export function readTree(root: string): Tree {
  const { tree, read, discovery } = readRepo(root);
  const { files } = tree;
  const { deployables } = discovery;
  const ids = deployables.map((d) => d.id);
  const owner = (file: string): string | null =>
    ownerOf(file, deployables)?.id ?? null;
  const proof = files
    .filter(isTestEvidence)
    .map((file) => ({ file, evidence: runnerDepths(file, read(file)) }))
    .filter(({ evidence }) =>
      evidence.depths.some((d) => d === 'api' || d === 'ui_e2e'),
    );
  return {
    problems: ({ journeys, path }) => [
      ...unknownDeployables(journeys, ids, path),
      ...directoryPaths(journeys, files, path),
    ],
    testsOf: (journeys) => {
      const tests = new Map<string, string[]>();
      for (const { file, evidence } of proof) {
        const place = { journeys, ownerOf: owner, results: new Map() };
        const placed = placeFile(file, evidence, place);
        if ('reason' in placed) continue;
        for (const id of placed.journeys) {
          tests.set(id, [...(tests.get(id) ?? []), file]);
        }
      }
      return tests;
    },
  };
}
