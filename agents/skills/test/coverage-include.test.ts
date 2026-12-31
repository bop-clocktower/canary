// #2098: `coverage.include` is a hand-kept list, and a skill left off it is not
// measured at all (canary-strix was not). Every skill's scripts dir must be
// listed. The floors are global, so listing a skill gives it no floor of its own.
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
  const exclude = config.test?.coverage?.exclude ?? [];
  // A whole-dir glob. One file name would leave the dir's other files out.
  const listed = (dir: string) =>
    include.some(
      (glob) => glob === `${dir}/*.mjs` || glob === `${dir}/**/*.mjs`,
    ) && !exclude.some((glob) => glob.startsWith(`${dir}/`));

  it('lists every skill scripts dir', () => {
    const unlisted = dirs.filter((dir) => !listed(dir));
    // Zero dirs found would be an abstention, not a pass.
    expect(dirs.length).toBeGreaterThan(0);
    expect(unlisted).toEqual([]);
  });
});
