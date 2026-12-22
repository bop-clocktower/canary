import { describe, expect, it, vi } from 'vitest';

import { buildCoverageMapCommand } from '../src/coverage-map/cli.js';

// Only a missing root is turned into an abstention. Any other failure must
// surface as itself, not be reported as "nothing was mapped".
vi.mock('../src/coverage-map/build.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/coverage-map/build.js')>()),
  buildFromRoot: () => {
    throw new Error('disk on fire');
  },
}));

describe('canary coverage-map report, unexpected errors', () => {
  it('rethrows an error that is not a missing root, printing nothing', async () => {
    const out: string[] = [];
    const cmd = buildCoverageMapCommand({
      out: (s) => out.push(s),
      err: (s) => out.push(s),
      cwd: () => '/acme/repo',
    });
    await expect(cmd.parseAsync(['report'], { from: 'user' })).rejects.toThrow(
      'disk on fire',
    );
    expect(out).toEqual([]);
  });
});
