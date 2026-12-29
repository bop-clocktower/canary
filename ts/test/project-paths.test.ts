/**
 * Canary works in a repo that never installed harness: its own config file and
 * its own findings folder, with harness's used when they are there.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadGuardianConfig } from '../src/guardian/pr-check.js';
import {
  canHoldAnalyses,
  defaultAnalysesDir,
  defaultConfigPath,
} from '../src/util/project-paths.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canary-paths-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (name: string, value: unknown): string => {
  const path = join(root, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
};

describe('defaultConfigPath', () => {
  it('names canary.config.json when there is no config at all', () => {
    expect(defaultConfigPath(root)).toBe(join(root, 'canary.config.json'));
  });

  it('uses harness.config.json when it is the only one', () => {
    const harness = put('harness.config.json', {});
    expect(defaultConfigPath(root)).toBe(harness);
  });

  it('prefers canary.config.json when both exist', () => {
    put('harness.config.json', {});
    const own = put('canary.config.json', {});
    expect(defaultConfigPath(root)).toBe(own);
  });
});

describe('loadGuardianConfig on canary.config.json', () => {
  it('reads a top-level guardian block', () => {
    const own = put('canary.config.json', {
      guardian: { pr: { gate: 'hard' } },
    });
    const [config, warning] = loadGuardianConfig(own);
    expect(warning).toBeNull();
    expect(config.pr_gate).toBe('hard');
  });

  it('also accepts the block copied over with its canary wrapper', () => {
    const own = put('canary.config.json', {
      canary: { guardian: { pr: { gate: 'hard' } } },
    });
    expect(loadGuardianConfig(own)[0].pr_gate).toBe('hard');
  });

  it('ignores a top-level guardian block in harness.config.json', () => {
    const harness = put('harness.config.json', {
      guardian: { pr: { gate: 'hard' } },
    });
    expect(loadGuardianConfig(harness)[0].pr_gate).toBe('soft');
  });
});

describe('defaultAnalysesDir', () => {
  it('is .canary/analyses without a .harness folder, creating nothing', () => {
    expect(defaultAnalysesDir(root)).toBe(join(root, '.canary', 'analyses'));
    expect(existsSync(join(root, '.canary'))).toBe(false);
  });

  it('stays .harness/analyses in a harness repo', () => {
    mkdirSync(join(root, '.harness'));
    expect(defaultAnalysesDir(root)).toBe(join(root, '.harness', 'analyses'));
  });

  it('stays .harness/analyses with only harness.config.json', () => {
    put('harness.config.json', {});
    expect(defaultAnalysesDir(root)).toBe(join(root, '.harness', 'analyses'));
  });
});

describe('canHoldAnalyses', () => {
  it('needs the parent folder to exist', () => {
    const dir = join(root, '.harness', 'analyses');
    expect(canHoldAnalyses(dir)).toBe(false);
    mkdirSync(join(root, '.harness'));
    expect(canHoldAnalyses(dir)).toBe(true);
  });

  it('accepts .canary before it exists, because canary creates it', () => {
    expect(canHoldAnalyses(join(root, '.canary', 'analyses'))).toBe(true);
  });
});
