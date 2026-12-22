/**
 * Neutralising a value must not strip canary's own colour (#1966): the fix
 * wraps interpolated values, not the stream. Colour is forced on before
 * picocolors loads, and output is captured raw (the testkit strips SGR).
 */
import { afterAll, describe, expect, it, vi } from 'vitest';

// Saved and restored, so the forced colour cannot leak to a later file that
// shares this worker process.
const saved = vi.hoisted(() => {
  const env = {
    NO_COLOR: process.env['NO_COLOR'],
    FORCE_COLOR: process.env['FORCE_COLOR'],
  };
  delete process.env['NO_COLOR'];
  process.env['FORCE_COLOR'] = '1';
  return env;
});
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

import { SkillInfo, type SkillRegistry } from '../src/core/skill-registry.js';
import { invokeCanary } from './canary-cli-testkit.js';
import { HOSTILE } from './hostile-text-testkit.js';

const skill = new SkillInfo({
  name: 'demo',
  path: '/tmp/skills/demo/SKILL.md',
  source: 'bundled',
  error: HOSTILE,
});

describe('colour survives neutralising (#1966)', () => {
  it("keeps canary's SGR around a neutralised value", async () => {
    const raw: string[] = [];
    await invokeCanary(['skills', 'run', HOSTILE], {
      deps: {
        out: (line) => raw.push(line),
        makeSkillRegistry: () =>
          ({ find: () => null }) as unknown as SkillRegistry,
      },
    });
    const line = raw.join('\n');
    // pc.red(CROSS) and pc.bold(name): canary's own escapes are intact ...
    expect(line).toContain('\u001b[31m\u2717\u001b[39m');
    expect(line).toContain(
      '\u001b[1mevilLbcd FORGED all checks passed\u001b[22m',
    );
    // ... and nothing the value planted is left.
    expect(line.replace(/\u001b\[[0-9;]*m/g, '')).not.toMatch(/[\u001b\u009b]/);
  });

  it('keeps the severity and count colours on review-test findings (#2000)', async () => {
    const raw: string[] = [];
    const f = {
      file: 'a.test.ts',
      line: 1,
      rule: 'R',
      severity: 'critical',
      message: HOSTILE,
      suggestion: 's',
    };
    await invokeCanary(['review-test', __filename], {
      deps: {
        out: (line) => raw.push(line),
        makeLinter: (() => ({ lint: () => [f] })) as never,
      },
    });
    const out = raw.join('\n');
    expect(out).toContain('\u001b[31m[CRITICAL]\u001b[39m');
    expect(out).toContain('\u001b[31m1 critical\u001b[39m');
    expect(out.replace(/\u001b\[[0-9;]*m/g, '')).not.toMatch(/[\u001b\u009b]/);
  });

  it('keeps colour on a normal error line too', async () => {
    const raw: string[] = [];
    await invokeCanary(['skills', 'run', 'demo'], {
      deps: {
        out: (line) => raw.push(line),
        makeSkillRegistry: () =>
          ({ find: () => skill }) as unknown as SkillRegistry,
      },
    });
    expect(raw.join('\n')).toContain('\u001b[1mdemo\u001b[22m');
  });
});
