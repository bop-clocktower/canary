// katana reads a diff's paths and hunks as git wrote them (#1333 follow-up): a
// deleted test is judged where its file WAS, and a line of a hunk is never a
// file header. Each case is a real `git diff`, so the counts are git's own.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/katana/scripts/cli.mjs';
import { findDeletions } from '../claude-code/katana/scripts/diffscan.mjs';

const AREA = 'src/earnings/gatekeeper.ts';
const NEAR = 'src/earnings/__tests__/flow.test.ts';
const FAR = 'e2e/flow.test.ts';
const from = (spec: string) => `import { isOpen } from '${spec}';`;
const NEAR_IMPORT = from('../gatekeeper');
const FAR_IMPORT = from('../src/earnings/gatekeeper');
const FAR_MOCK = "vi.mock('../src/earnings/gatekeeper');";
const OPENS = "it('opens', () => {});";
// Enough unchanged lines that git still sees a rename, and that the import and
// the deleted test sit in separate hunks.
const REST = Array.from(
  { length: 12 },
  (_, i) => `it('other ${i}', () => {});`,
);

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

type Files = Record<string, string[] | string>;

/** A repo whose tree is `after`, and the diff that took it there. */
function change(before: Files, after: Files, ...flags: string[]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-paths-'));
  tmps.push(tmp);
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: tmp, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout;
  };
  const write = (files: Files) => {
    for (const [rel, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      const text = typeof body === 'string' ? body : body.join('\n') + '\n';
      fs.writeFileSync(path.join(tmp, rel), text);
    }
  };
  git('init', '-q');
  write(before);
  git('add', '-A');
  for (const rel of Object.keys(before)) {
    if (!(rel in after)) fs.rmSync(path.join(tmp, rel));
  }
  const tree = git('write-tree').trim();
  write(after);
  git('add', '-A');
  return { tmp, diff: git('diff', '--cached', '-M', ...flags, tree) };
}

function strict({ tmp, diff }: { tmp: string; diff: string }, json = false) {
  const map = path.join(tmp, 'areas.json');
  fs.writeFileSync(
    map,
    JSON.stringify({
      generated: '2026-07-20T00:00:00Z',
      areas: [{ path: AREA, risk_score: 0.9, symbols: ['gatekeeper'] }],
    }),
  );
  fs.writeFileSync(path.join(tmp, 'd.patch'), diff);
  const out: string[] = [];
  const log = vi
    .spyOn(console, 'log')
    .mockImplementation((s) => void out.push(String(s)));
  const code = main(
    [
      ...['--repo', tmp, '--diff-file', path.join(tmp, 'd.patch')],
      ...['--critical-areas', map, '--strict', '--no-write'],
      ...(json ? ['--json'] : []),
    ],
    { now: () => new Date('2026-07-21T00:00:00Z') },
  );
  log.mockRestore();
  return { code, text: out.join('\n') };
}

describe('a renamed test file is judged by its old path', () => {
  it('its last real test deleted on the way out of the area alarms', () => {
    const c = change(
      { [NEAR]: [NEAR_IMPORT, ...REST, OPENS] },
      { [FAR]: REST },
    );
    expect(c.diff).toContain(`rename from ${NEAR}`);
    const r = strict(c, true);
    expect(r.code).toBe(1);
    // The file a reader can open, and where it was when it covered the area.
    const [finding] = JSON.parse(r.text).findings;
    expect(finding.file).toBe(FAR);
    expect(finding.evidence).toContain(NEAR);
  });

  it('so it does when the new file mocks the area', () => {
    const c = change(
      { [NEAR]: [NEAR_IMPORT, ...REST, OPENS] },
      { [FAR]: [FAR_IMPORT, FAR_MOCK, ...REST] },
    );
    expect(strict(c).code).toBe(1);
  });

  it('a file near the area only by its old path still belonged to it', () => {
    // No import at all: the symbol in the title and the old directory tie it.
    const c = change(
      { [NEAR]: [...REST, "it('gatekeeper opens', () => {});"] },
      { [FAR]: REST },
    );
    expect(strict(c).code).toBe(1);
  });

  it('a test file renamed to something no runner collects is still judged', () => {
    const c = change(
      { 'src/earnings/flow.test.ts': [from('./gatekeeper'), ...REST, OPENS] },
      { 'src/earnings/flow.ts': [from('./gatekeeper'), ...REST] },
    );
    expect(strict(c).code).toBe(1);
  });

  it('a mock that was there before the rename still excuses the deletion', () => {
    const c = change(
      {
        [NEAR]: ["vi.mock('../gatekeeper');", NEAR_IMPORT, ...REST, OPENS],
        'src/earnings/__tests__/clock.test.ts': REST,
      },
      { [FAR]: REST, 'src/earnings/__tests__/clock.test.ts': REST },
    );
    const r = strict(c);
    expect(r.code).toBe(3);
    expect(r.text).toContain('mocked it');
    expect(r.text).toContain(NEAR);
  });

  it('coverage that remains is read at the new path', () => {
    const c = change(
      { [NEAR]: [NEAR_IMPORT, ...REST, OPENS] },
      { [FAR]: [FAR_IMPORT, ...REST] },
    );
    expect(strict(c).code).toBe(0);
  });

  it('a rename that deletes nothing raises nothing', () => {
    const same = change({ [NEAR]: REST }, { [FAR]: REST });
    expect(strict(same).code).toBe(0);
    const edited = change(
      { [NEAR]: [NEAR_IMPORT, ...REST] },
      { [FAR]: [FAR_IMPORT, ...REST] },
    );
    expect(strict(edited)).toMatchObject({ code: 0 });
    expect(findDeletions(edited.diff)).toEqual([]);
  });
});

describe('a line of a hunk is never a file header', () => {
  const before = [FAR_IMPORT, ...REST, OPENS];

  it('an added `++ b/...` line', () => {
    const c = change(
      { [FAR]: before },
      { [FAR]: [`${FAR_MOCK}${FAR_IMPORT}`, ...REST, '++ b/e2e/flow.test.ts'] },
    );
    expect(c.diff).toContain('\n+++ b/e2e/flow.test.ts\n');
    expect(strict(c).code).toBe(1);
  });

  it('a removed `-- a/...` line beside an added `++ b/...` one', () => {
    const c = change(
      { [FAR]: [FAR_IMPORT, ...REST, '-- a/x.ts', OPENS, 'end'] },
      { [FAR]: [...REST, '++ b/x.ts', 'end'] },
    );
    expect(c.diff).toContain('\n--- a/x.ts\n');
    expect(findDeletions(c.diff)).toMatchObject([{ name: 'opens', file: FAR }]);
    expect(strict(c).code).toBe(1);
    const flat = change(
      { [FAR]: ['-- a/x.ts', OPENS] },
      { [FAR]: ['++ b/x.ts', 'end'] },
      '-U0',
    );
    expect(findDeletions(flat.diff)).toMatchObject([{ file: FAR }]);
  });
});

describe('hunks are read by their counts', () => {
  it('`@@ -1 +1 @@` has one line on each side', () => {
    const c = change({ [FAR]: [`${FAR_IMPORT} ${OPENS}`] }, { [FAR]: ['//'] });
    expect(c.diff).toContain('@@ -1 +1 @@');
    expect(strict(c).code).toBe(1);
  });

  it('`\\ No newline at end of file` is not a line of the file', () => {
    const kept = [NEAR_IMPORT, "vi.mock('../gatekeeper');", ...REST];
    const c = change(
      { [NEAR]: [...kept, OPENS].join('\n') },
      { [NEAR]: kept.join('\n') },
    );
    expect(c.diff).toContain('\\ No newline at end of file');
    // Rebuilt exactly: the mock is known to predate the diff, not guessed at.
    const r = strict(c);
    expect(r.code).toBe(3);
    expect(r.text).toContain('but mocked it');
    expect(r.text).not.toContain('malformed');
  });

  const deletion = () =>
    change(
      { [FAR]: [FAR_IMPORT, ...REST, OPENS] },
      { [FAR]: [FAR_IMPORT, ...REST] },
    );

  it('a diff cut off inside a hunk is not a pass', () => {
    const c = deletion();
    const cut = c.diff.slice(0, c.diff.indexOf(`-${OPENS}`));
    const r = strict({ ...c, diff: cut });
    expect(r.code).toBe(3);
    expect(r.text).toContain(`malformed`);
    expect(r.text).toContain(FAR);
    expect(JSON.parse(strict({ ...c, diff: cut }, true).text)).toMatchObject({
      abstained: true,
      malformed_files: [FAR],
    });
  });

  it('a hunk longer than its counts is read on, and not a pass', () => {
    const c = deletion();
    const diff = c.diff.replace(/^@@ -(\d+),\d+ /m, '@@ -$1,3 ');
    expect(findDeletions(diff)).toMatchObject([{ name: 'opens' }]);
    expect(strict({ ...c, diff }).code).toBe(3);
  });

  it('the text around the patches of a mail or `git log -p` is not malformed', () => {
    const { tmp, diff } = deletion();
    const mail = `From 1 Mon\nSubject: x\n---\n e2e/flow.test.ts | 1 -\n\n${diff}-- \n2.50.0\n\nFrom 2 Mon\n---\n a | 1 +\n - b\n\n`;
    const log = `commit 1\n\n    - subject\n\n${diff}\ncommit 2\n\n    + subject\n`;
    for (const text of [mail, log])
      expect(strict({ tmp, diff: text }).code).toBe(0);
  });

  it('a path the diff touches twice is not decided from either half', () => {
    const c = change(
      { [FAR]: [FAR_IMPORT, ...REST, OPENS] },
      { [FAR]: [FAR_MOCK, FAR_IMPORT, ...REST] },
    );
    const head = c.diff.slice(0, c.diff.indexOf('@@'));
    const [, first, second] = c.diff.split(/^(?=@@)/m);
    const r = strict({ ...c, diff: head + first + head + second });
    expect(r.code).toBe(3);
    expect(r.text).toContain('may have mocked it');
  });
});
