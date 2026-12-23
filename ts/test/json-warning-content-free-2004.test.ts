/**
 * #2004: a malformed JSON config warns with a content-free reason, at the
 * source.
 *
 * On Node 22 a JSON.parse message quotes the bytes it failed on, and a config
 * file is repository content. `readJsonWithWarning` used to forward that
 * message, so every caller (migrator, MCP validator, company knowledge,
 * guardian) could print a planted escape sequence. Each caller's warning path
 * is driven here with one planted file: ESC 2J, U+202E, U+200B and a C1 CSI
 * right next to the syntax error, plus a marker that stands for file content.
 *
 * The ts `jsonErrorReason` is the twin of agents/skills/lib/hardening/
 * errors.mjs (ts/src cannot import skill code, ADR 0051), so the parity block
 * runs both on the same inputs and demands the same bytes.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CompanyKnowledge } from '../src/core/company-knowledge.js';
import { readJsonWithWarning } from '../src/core/config-validation.js';
import {
  jsonErrorReason,
  systemErrorReason,
} from '../src/core/hardening/index.js';
import { collectConfigWarnings } from '../src/core/mcp-validator.js';
import { HarnessMigrator } from '../src/core/migrator.js';
import { parseBaseline } from '../src/core/scan-baseline.js';
import { loadGuardianConfig } from '../src/guardian/pr-check.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_ERRORS = join(ROOT, 'agents/skills/lib/hardening/errors.mjs');
const SKILL_BASELINE = join(ROOT, 'agents/skills/lib/scan-baseline.mjs');

const HOSTILE = '\u001b[2J\u202e\u200b\u009b31m';
const MARKER = 'SECRETPAYLOAD';
/** Two shapes V8 quotes: the token itself, and a snippet after a key. */
const PLANTS = [`${HOSTILE}${MARKER}`, `{"k": ${MARKER}${HOSTILE}`];
const REASON =
  /not valid JSON: SyntaxError (at position \d+|\(no position given\))$/;

function expectContentFree(warning: string | null | undefined): void {
  expect(warning).toBeTruthy();
  for (const ch of ['\u001b', '\u202e', '\u200b', '\u009b', '[2J', MARKER]) {
    expect(warning).not.toContain(ch);
  }
  expect(warning).toMatch(REASON);
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canary-2004-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function plant(rel: string, body: string): string {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, 'utf-8');
  return path;
}

describe.each(PLANTS)('a planted malformed file (%#)', (body) => {
  it('readJsonWithWarning keeps the path label, drops the parser text', () => {
    const path = plant('bad.json', body);
    const [data, warning] = readJsonWithWarning(path);
    expect(data).toBeNull();
    expect(warning?.startsWith(`${path} exists but is not valid JSON: `)).toBe(
      true,
    );
    expectContentFree(warning);
  });

  it('migrator detect: harness.config.json and .canary/company.json', () => {
    plant('harness.config.json', body);
    mkdirSync(join(dir, '.harness'));
    plant('.canary/company.json', body);
    const home = mkdtempSync(join(tmpdir(), 'canary-2004-home-'));
    try {
      const ctx = new HarnessMigrator(home).detect(dir);
      expect(ctx.config_warnings).toHaveLength(2);
      ctx.config_warnings.forEach(expectContentFree);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('mcp-validator collectConfigWarnings', () => {
    plant('.mcp.json', body);
    const warnings = collectConfigWarnings(dir, join(dir, 'no-home'));
    expect(warnings).toHaveLength(1);
    expectContentFree(warnings[0]);
  });

  it('company knowledge load', () => {
    plant('.canary/company.json', body);
    const ck = CompanyKnowledge.load(dir, null, join(dir, 'no-home'));
    expect(ck.error.startsWith('.canary/company.json: ')).toBe(true);
    expectContentFree(ck.error);
  });

  it('guardian loadGuardianConfig', () => {
    const [, warning] = loadGuardianConfig(plant('harness.config.json', body));
    expectContentFree(warning);
  });
});

describe('controls', () => {
  it('a valid file gives data and no warning', () => {
    const path = plant('ok.json', JSON.stringify({ a: 1 }));
    expect(readJsonWithWarning(path)).toEqual([{ a: 1 }, null]);
  });

  it('a missing file is still [null, null]', () => {
    expect(readJsonWithWarning(join(dir, 'nope.json'))).toEqual([null, null]);
  });

  it('an unreadable path names the errno code, not the fs message', () => {
    const [data, warning] = readJsonWithWarning(dir);
    expect(data).toBeNull();
    expect(warning).toBe(`${dir} exists but could not be read: EISDIR`);
  });

  it('the path label itself goes through plain', () => {
    const path = plant(`a${HOSTILE}b.json`, '{');
    const [, warning] = readJsonWithWarning(path);
    expect(warning).not.toMatch(/[\u001b\u202e\u200b\u009b]/);
    expect(warning).toMatch(REASON);
  });
});

describe.each(PLANTS)('scan-baseline parseBaseline (%#)', (body) => {
  it('a malformed baseline errors with the content-free reason', () => {
    const { baseline, error } = parseBaseline(body, 'cassandra');
    expect(baseline).toBeUndefined();
    expect(error?.startsWith('is not valid JSON: SyntaxError ')).toBe(true);
    expectContentFree(error);
  });

  it('matches agents/skills/lib/scan-baseline.mjs byte for byte', async () => {
    const skill = (await import(pathToFileURL(SKILL_BASELINE).href)) as {
      parseBaseline: typeof parseBaseline;
    };
    expect(parseBaseline(body, 'cassandra')).toEqual(
      skill.parseBaseline(body, 'cassandra'),
    );
  });
});

function parseError(text: string): unknown {
  try {
    JSON.parse(text);
  } catch (e) {
    return e;
  }
  throw new Error('expected a parse failure');
}

describe('parity with agents/skills/lib/hardening/errors.mjs', () => {
  const inputs: Array<[string, unknown]> = [
    ...PLANTS.map((p, i): [string, unknown] => [`plant ${i}`, parseError(p)]),
    ['positioned', parseError('{"k":1')],
    ['message without a position', new SyntaxError(`${HOSTILE} oops`)],
    ['custom name', Object.assign(new Error('position 7'), { name: 'X' })],
    ['a string', `position 3 ${MARKER}`],
    ['null', null],
    ['undefined', undefined],
    [
      'an errno error',
      Object.assign(new Error('EACCES: x'), { code: 'EACCES' }),
    ],
  ];

  it.each(inputs)('%s', async (_label, input) => {
    const skill = (await import(pathToFileURL(SKILL_ERRORS).href)) as {
      jsonErrorReason: (e: unknown) => string;
      systemErrorReason: (e: unknown) => string;
    };
    expect(jsonErrorReason(input)).toBe(skill.jsonErrorReason(input));
    expect(systemErrorReason(input)).toBe(skill.systemErrorReason(input));
    expect(jsonErrorReason(input)).not.toContain(MARKER);
    expect(jsonErrorReason(input)).not.toMatch(/[\u001b\u202e\u200b\u009b]/);
  });
});
