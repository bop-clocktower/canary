// #1740: katana printed critical-areas.json paths raw (CWE-150).
//
// The map is generated from tracked paths, and git allows ESC, C1 controls
// and bidi overrides in a file name. An area path flowed into the finding
// line, the not-assessed list and its evidence, and from there to the
// terminal, so an ESC sequence could rewrite the screen and U+202E could
// reorder what the operator reads. The text sink now shows every \p{C} (and
// U+2028/2029) as a visible escape, the way `canary critical-areas` does
// (ts/src/critical-areas/show-path.ts).
//
// Every control and invisible character below is written as a `\u` escape,
// never as a raw byte (CWE-1007).

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/katana/scripts/cli.mjs';
import { visible } from '../claude-code/katana/scripts/verdict-text.mjs';

const now = () => new Date('2026-11-25T00:00:00Z');

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

// Deletes the last test naming the points service: a real alarm on the area.
const LAST_COVERAGE = `diff --git a/tests/test_points.py b/tests/test_points.py
--- a/tests/test_points.py
+++ b/tests/test_points.py
@@ -1,3 +1,1 @@
-def test_points_service_earns():
-    assert True
 x = 1
`;

// ESC (a screen-clear CSI), a C1 CSI, and a right-to-left override.
const HOSTILE = '\u001b[2J\u009b31m\u202e';
const AREAS = [
  // Alarms: the path reaches the finding line.
  { path: `src/${HOSTILE}loyalty/points.service.ts`, risk_score: 0.92 },
  // A one-letter basename gives no symbol: the path reaches the not-assessed
  // list and its evidence.
  { path: `src/${HOSTILE}/q.ts`, risk_score: 0.9 },
];

function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-cc-'));
  tmps.push(tmp);
  fs.mkdirSync(path.join(tmp, 'tests'));
  fs.writeFileSync(path.join(tmp, 'tests', 'test_points.py'), 'x = 1\n');
  const diffPath = path.join(tmp, 'changes.diff');
  fs.writeFileSync(diffPath, LAST_COVERAGE);
  const mapPath = path.join(tmp, 'critical-areas.json');
  fs.writeFileSync(
    mapPath,
    JSON.stringify({ generated: '2026-11-24T00:00:00Z', areas: AREAS }),
  );
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    out.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  main(
    [
      '--repo',
      tmp,
      '--diff-file',
      diffPath,
      '--no-write',
      '--critical-areas',
      mapPath,
    ],
    { now },
  );
  vi.restoreAllMocks();
  return out.join('\n');
}

describe('critical-area paths reach the terminal escaped (#1740)', () => {
  it('no raw \\p{C} character reaches stdout', () => {
    const text = run();
    // The fixture really did reach both sinks, so this is not a vacuous pass.
    expect(text).toContain('removed the last coverage of');
    expect(text).toContain('not assessed');
    for (const line of text.split('\n')) {
      expect(line).not.toMatch(/[\p{C}\u2028\u2029]/u);
    }
  });

  it('shows ESC, the C1 control and U+202E as visible escapes', () => {
    const text = run();
    expect(text).toContain('src/\\x1b[2J\\x9b31m\\u{202e}loyalty/');
    expect(text).toContain('src/\\x1b[2J\\x9b31m\\u{202e}/q.ts');
  });
});

// `##[error]` is a CI log command wherever it stands on a line. Older lines
// (the alarm, the malformed-diff warning, --check) print paths as they are.
describe('visible: a CI log command in a path', () => {
  it.each(['##[error]x.test.ts', 'a/##[group]b/###[debug]c.ts'])(
    'shows %s without the marker the runner reads',
    (name) => {
      const shown = visible(
        `  [critical] ${name}::t removed the last coverage`,
      );
      expect(shown).not.toContain('##[');
      expect(shown.replaceAll('\\x23', '#')).toContain(name);
    },
  );

  it('leaves other hashes and brackets alone', () => {
    const line = '  [critical] a#b/## c/[id].test.ts::#1 [x]';
    expect(visible(line)).toBe(line);
  });
});
