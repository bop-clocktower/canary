/**
 * canary-harley (#616, hardening parity #1780) -- three classes checked
 * against harley: GFM autolinks in the markdown report, a source file that
 * leaves the root through a symlink, and error text that could carry bytes
 * from a file. Fixtures are synthetic.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { main } from '../claude-code/canary-harley/scripts/cli.mjs';
import {
  buildProposal,
  renderMarkdown,
} from '../claude-code/canary-harley/scripts/proposal.mjs';
import { safe } from '../claude-code/canary-harley/scripts/safe.mjs';

const CODEC_TS = `export function encodeToken(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
export function decodeToken(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
`;

const MARKER = 'MARKER-7f3a-do-not-print';

let root = '';
let outside = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-root-'));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-outside-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

function write(base: string, relative: string, text: string): string {
  const file = path.join(base, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

/** Call `main` and capture what it prints. */
async function run(argv: string[], deps: { engineDirs?: string[] } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(
    (...args: unknown[]) => void out.push(`${args.join(' ')}\n`),
  );
  vi.spyOn(console, 'error').mockImplementation(
    (...args: unknown[]) => void err.push(`${args.join(' ')}\n`),
  );
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const code = await main(argv, deps);
  vi.mocked(console.log).mockRestore();
  vi.mocked(console.error).mockRestore();
  vi.mocked(process.stdout.write).mockRestore();
  return { code, stdout: out.join(''), stderr: err.join('') };
}

/** Every file under `dir`, as sorted paths relative to it. */
function listing(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

describe('canary-harley parity: GFM autolinks stay inert (#1780)', () => {
  it('defangs a scheme URL', () => {
    const text = safe('see https://evil.example/x and ftp://evil.example');
    expect(text).not.toContain('://');
    expect(text).toContain('https[:]//evil.example/x');
    expect(text).toContain('ftp[:]//evil.example');
  });

  it('defangs a www host, whatever its case', () => {
    const text = safe('go to www.evil.example or WWW.evil.example');
    expect(text).not.toMatch(/www\./i);
    expect(text).toContain('www[.]evil.example');
    expect(text).toContain('WWW[.]evil.example');
  });

  it('defangs a bare email', () => {
    const text = safe('mail owner@evil.example now');
    expect(text).toBe('mail owner[@]evil.example now');
  });

  it('is idempotent over all three triggers', () => {
    const once = safe('https://a.example www.b.example c@d.example');
    expect(safe(once)).toBe(once);
  });

  it('prints no live link, image or tag from planted type text', () => {
    const planted =
      'export function scoreWidget(widget: Widget<[click](https://evil.example) ' +
      'www.evil.example owner@evil.example <img src=x>>): number {\n' +
      '  return 1;\n}\n';
    const proposal = buildProposal({
      path: 'src/www.evil.example/owner@evil.example.ts',
      source: planted,
      names: ['scoreWidget'],
      only: 'https://evil.example',
    });
    const text = renderMarkdown(proposal);
    expect(text).not.toContain('://');
    expect(text).not.toMatch(/www\./i);
    expect(text).not.toMatch(/(?<!\[)@/);
    // Link, image and tag openers are escaped wherever input put them.
    expect(text).not.toMatch(/(?<!\\)\[click/);
    expect(text).not.toMatch(/(?<!\\)<img/);
    expect(text).not.toMatch(/(?<!\\)\]\(/);
  });

  it('keeps a candidate id readable as it was issued', () => {
    const proposal = buildProposal({
      path: 'src/codec.ts',
      source: CODEC_TS,
      names: ['encodeToken', 'decodeToken'],
    });
    const text = renderMarkdown(proposal);
    const candidates = (proposal as { candidates: { id: string }[] })
      .candidates;
    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(text).toContain(`   - id: ${candidate.id}\n`);
    }
  });
});

describe('canary-harley parity: a source may not leave the root by symlink (#1780)', () => {
  it('refuses a file symlink that points outside the root', async () => {
    const target = write(outside, 'secret.ts', CODEC_TS);
    fs.mkdirSync(path.join(root, 'src'));
    const link = path.join(root, 'src', 'codec.ts');
    fs.symlinkSync(target, link);
    const r = await run(['propose', link, '--root', root, '--json']);
    expect(r.code).toBe(3);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('symlink');
    expect(r.stderr).not.toContain('encodeToken');
  });

  it('refuses a file reached through a directory symlink out of the root', async () => {
    write(outside, 'lib/codec.ts', CODEC_TS);
    fs.symlinkSync(path.join(outside, 'lib'), path.join(root, 'src'));
    const file = path.join(root, 'src', 'codec.ts');
    const r = await run(['propose', file, '--root', root]);
    expect(r.code).toBe(3);
    expect(r.stdout).toBe('');
  });

  it('writes nothing when emit is given such a symlink', async () => {
    const target = write(outside, 'secret.ts', CODEC_TS);
    fs.mkdirSync(path.join(root, 'src'));
    const link = path.join(root, 'src', 'codec.ts');
    fs.symlinkSync(target, link);
    // The id is real: it is the one the target itself yields, so only the
    // symlink can be what stops the write.
    const seen = await run(['propose', target, '--root', outside, '--json']);
    const id: string = JSON.parse(seen.stdout).candidates[0].id;
    const direct = await run([
      'emit',
      target,
      '--root',
      outside,
      '--confirm',
      id,
    ]);
    expect(direct.code).toBe(0);
    const r = await run(['emit', link, '--root', root, '--confirm', id]);
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('symlink');
    expect(listing(path.join(root, 'tests'))).toEqual([]);
  });

  it('still reads a symlink that stays inside the root', async () => {
    const target = write(root, 'lib/codec.ts', CODEC_TS);
    fs.mkdirSync(path.join(root, 'src'));
    const link = path.join(root, 'src', 'codec.ts');
    fs.symlinkSync(target, link);
    const r = await run(['propose', link, '--root', root, '--json']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).candidates.length).toBeGreaterThan(0);
  });
});

describe('canary-harley parity: errors carry no file bytes (#1780)', () => {
  it('prints only the error name when the engine extractor throws', async () => {
    const dir = path.join(root, 'engine');
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, 'mcp-server.js'),
      'export function extractFileFunctions() {\n' +
        `  throw new RangeError('unexpected token near ${MARKER}');\n}\n`,
    );
    const file = write(root, 'src/codec.ts', CODEC_TS);
    const out = path.join(root, 'out', 'proposal.json');
    const r = await run(['propose', file, '--root', root, '--json-out', out], {
      engineDirs: [dir],
    });
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('canary-harley: internal error (RangeError)\n');
    expect(fs.existsSync(out)).toBe(false);
  });

  it('keeps a marker in a malformed source out of every output', async () => {
    const malformed =
      `// ${MARKER}\n` +
      'export function encodeToken(text: string): Uint8Array {\n' +
      `  const note = "${MARKER};\n` +
      '  return ((([{ ' +
      MARKER +
      '\n' +
      'export function decodeToken(bytes: Uint8Array: string {{{\n';
    const file = write(root, 'src/codec.ts', malformed);
    const out = path.join(root, 'out', 'proposal.json');
    const md = await run(['propose', file, '--root', root, '--json-out', out]);
    const json = await run(['propose', file, '--root', root, '--json']);
    for (const text of [md.stdout, md.stderr, json.stdout, json.stderr]) {
      expect(text).not.toContain(MARKER);
    }
    if (fs.existsSync(out)) {
      expect(fs.readFileSync(out, 'utf8')).not.toContain(MARKER);
    }
    expect([0, 3]).toContain(md.code);
  });

  it('names the code, not the message, when a source cannot be read', async () => {
    const dir = path.join(root, 'src', 'codec.ts');
    fs.mkdirSync(dir, { recursive: true });
    const r = await run(['propose', dir, '--root', root]);
    expect(r.code).toBe(3);
    expect(r.stderr).toMatch(/cannot read .*\(EISDIR\)\n$/);
    expect(r.stderr).not.toContain('illegal operation');
  });

  it('names the code, not the message, when an output cannot be written', async () => {
    const file = write(root, 'src/codec.ts', CODEC_TS);
    fs.writeFileSync(path.join(root, 'blocker'), 'a file\n');
    const out = path.join(root, 'blocker', 'proposal.json');
    const r = await run(['propose', file, '--root', root, '--json-out', out]);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/cannot write .*\((ENOTDIR|EEXIST)\)\n$/);
    expect(r.stderr).not.toContain('mkdir');
  });
});
