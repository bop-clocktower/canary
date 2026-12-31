/**
 * The report files the engine writes, which a CI job may print later (#2079).
 * A runner reads `##[error]` and `##vso[...]` anywhere in a log line, so no
 * file may hold one that came from the repository. The JSON still parses to
 * the text as it was.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { buildPack } from '../src/analysis/evidence/pack.js';
import { writePack } from '../src/analysis/evidence/render.js';
import { writeApiDelta } from '../src/guardian/delta-emitter.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const PWN = '##[error]PWN ##vso[task.complete result=Failed]';

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

/** The file holds the planted text and no command; returns its text. */
function inert(file: string): string {
  const text = readFileSync(join(root, file), 'utf-8');
  expect(text).toContain('PWN');
  expect(text).not.toMatch(/##(?:\[|vso)|^\s*::/m);
  return text;
}
const holds = (file: string) =>
  expect(JSON.stringify(JSON.parse(inert(file)))).toContain(PWN);

it('order --out', async () => {
  const out = join(root, 'plan.json');
  const args = ['order', `${PWN}.test.ts`, '--suite', 's', '--out', out];
  const res = await invokeCanary(args, { cwd: root });
  expect(res.code, res.stderr).toBe(0);
  holds('plan.json');
});

it('judomaster brief --json-out', async () => {
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'a.ts'), '// a\n'.repeat(5));
  const trace = join(root, 'trace.txt');
  writeFileSync(trace, `TypeError: ${PWN}\n    at f (/app/src/a.ts:2:1)\n`);
  const out = join(root, 'brief.json');
  const res = await invokeCanary([
    ...['judomaster', 'brief', trace, '--json-out', out, '--root', root],
  ]);
  expect(res.code, res.stderr).toBe(0);
  holds('brief.json');
});

it('manhunter --out and --json-out', async () => {
  await invokeCanary([
    ...['manhunter', '--root', root, '--release', PWN],
    ...['--out', join(root, 'd.md')],
  ]);
  await invokeCanary([
    ...['manhunter', '--root', root, '--release', PWN],
    ...['--json-out', join(root, 'd.json')],
  ]);
  inert('d.md');
  holds('d.json');
});

it('the evidence pack', () => {
  const at = '2026-02-01T00:00:00.000Z';
  const items = [
    {
      source: 'katana' as const,
      at,
      summary: PWN,
      ref: { kind: 'ledger-entry' as const, id: PWN },
    },
  ];
  const source = {
    ...{ id: 'katana' as const, path: PWN, state: 'partial' as const },
    ...{ reason: PWN, read: 1, inWindow: 1, undated: 0, items },
  };
  const scope = {
    ...{ since: '2026-01-01T00:00:00.000Z', until: at, at },
    ...{ root: '/repo', out: '/repo/out', commit: 'a'.repeat(40) },
  };
  expect(writePack(root, buildPack([source], scope)).exit).toBe(0);
  holds('evidence-pack.json');
  inert('evidence-pack.md');
});

it('the API delta', () => {
  const delta = {
    endpoints: { added: [{ method: 'GET', path: PWN }] },
  } as unknown as Parameters<typeof writeApiDelta>[0];
  writeApiDelta(delta, join(root, 'delta.json'));
  holds('delta.json');
});
