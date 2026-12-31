// #2098: `coverage.include` is a hand-kept list, and a skill left off it has no
// floor at all (canary-strix did). Every skill's scripts dir must be listed.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import config from '../vitest.config.js';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('coverage.include', () => {
  const dirs = readdirSync(join(SKILLS, 'claude-code'))
    .map((skill) => `claude-code/${skill}/scripts`)
    .filter((dir) => existsSync(join(SKILLS, dir)));
  const include = config.test?.coverage?.include ?? [];

  it('finds skill script dirs to check', () => {
    expect(dirs.length).toBeGreaterThan(0);
  });

  it.each(dirs)('lists %s', (dir) => {
    expect(include.some((glob) => glob.startsWith(`${dir}/`))).toBe(true);
  });
});
