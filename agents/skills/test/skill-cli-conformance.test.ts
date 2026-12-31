/**
 * Discovery-driven skill-CLI conformance suite (#479).
 *
 * The per-skill copies of these assertions are what drifted: canary-fail-fast's
 * inline prototype test was structurally unreachable and passed against the
 * buggy code, and canary-katana's used an argv where 2 of its 3 assertions
 * passed against the buggy code -- in the skill with the largest blast radius.
 * canary-shadow then shipped with a different `--help` contract, no
 * unknown-flag rejection, and the same prototype hole, and nobody noticed
 * because there was no shared contract to violate.
 *
 * So this suite does not enumerate skills. It DISCOVERS them: every SKILL.md
 * declaring `cli:` is a row, and a new skill is covered the moment it lands
 * rather than when someone remembers to add a seventh copy.
 *
 * The bridge between discovery and the per-skill flag set is `CLI_SPEC`: each
 * cli.mjs exports the spec it hands to `createParser`, and this suite generates
 * that skill's cases from it. A CLI that hand-rolls its parser again exports no
 * spec and fails the first assertion below.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

import { describe, it, expect, vi, afterEach } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.join(HERE, '..', 'claude-code');

/** Exit code argparse (and therefore this family) reserves for usage errors. */
const EXIT_USAGE = 2;

interface Row {
  name: string;
  dir: string;
  cli: string;
}

/** Every skill whose SKILL.md declares a `cli:` entry point. */
function discover(): Row[] {
  const rows: Row[] = [];
  for (const folder of fs.readdirSync(SKILL_ROOT).sort()) {
    const skillMd = path.join(SKILL_ROOT, folder, 'SKILL.md');
    if (!fs.existsSync(skillMd)) continue;
    const text = fs.readFileSync(skillMd, 'utf8');
    const declared = /^cli:\s*(\S+)\s*$/m.exec(text);
    if (!declared) continue;
    // The folder is the bare slash name (#1773); the CLI's prog is `name:`.
    const name = /^name:\s*(\S+)\s*$/m.exec(text)?.[1] ?? folder;
    rows.push({
      name,
      dir: path.join(SKILL_ROOT, folder),
      cli: path.join(SKILL_ROOT, folder, declared[1]),
    });
  }
  return rows;
}

const ROWS = discover();

afterEach(() => vi.restoreAllMocks());

/** Call a skill's exported `main`, capturing everything it writes. */
function callMain(
  main: (argv: string[]) => number,
  argv: string[],
): { code: number; stdout: string; stderr: string } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(
    (...a: unknown[]) => void stdout.push(a.join(' ')),
  );
  vi.spyOn(console, 'error').mockImplementation(
    (...a: unknown[]) => void stderr.push(a.join(' ')),
  );
  const code = main(argv);
  vi.restoreAllMocks();
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

it('discovers the skill CLIs (a zero denominator here is an abstention, not a pass)', () => {
  // Per #508: this suite passing over an empty row set would look identical to
  // it passing over a compliant family.
  expect(ROWS.length).toBeGreaterThanOrEqual(7);
});

describe.each(ROWS)('$name', (row) => {
  const load = async () => {
    const mod = await import(pathToFileURL(row.cli).href);
    return mod as { main: (argv: string[]) => number; CLI_SPEC?: any };
  };

  it('declares a cli: path that resolves', () => {
    expect(fs.existsSync(row.cli)).toBe(true);
  });

  it('is executable (the skill runner execs it via its shebang)', () => {
    // Mode 644 made `canary skills run` map EACCES to a bare exit 1 with no
    // output at all. It hit three skills in one round.
    const mode = fs.statSync(row.cli).mode;
    expect(mode & 0o111).toBeTruthy();
  });

  it('starts with a node shebang', () => {
    expect(
      fs.readFileSync(row.cli, 'utf8').startsWith('#!/usr/bin/env node'),
    ).toBe(true);
  });

  it('sets process.exitCode instead of calling process.exit (#791)', () => {
    // `process.exit()` tears the process down without waiting for stdout to
    // drain. On a pipe -- every CI step, every `| jq`, every orchestrator call
    // -- a `--json` payload larger than the pipe buffer is truncated while the
    // process still exits 0. Asserted statically for every discovered row so
    // the eighth CLI cannot reintroduce it; the behavioural proof is below.
    const src = fs.readFileSync(row.cli, 'utf8');
    for (const file of ['cli.mjs', 'main.mjs']) {
      expect(
        fs.readFileSync(path.join(path.dirname(row.cli), file), 'utf8'),
        `${row.name} ${file} must not call process.exit(...)`,
      ).not.toMatch(/\bprocess\.exit\((?!\))/);
    }
    // `await` is allowed: a CLI whose main() can return a Promise (canary-cry's
    // confirmed run, #608 P3) still sets exitCode, just after it settles.
    expect(src).toMatch(
      /process\.exitCode = skill \? await skill\.main\(argv\)/,
    );
  });

  it('routes argument parsing through the shared parser', async () => {
    // The mechanism that stops a seventh hand-rolled copy from landing.
    const mod = await load();
    expect(mod.CLI_SPEC, `${row.name} must export CLI_SPEC`).toBeDefined();
    expect(typeof mod.main).toBe('function');
  });

  it('prints usage on stdout and exits 0 for --help and -h', async () => {
    const { main } = await load();
    for (const spelling of ['--help', '-h']) {
      const r = callMain(main, [spelling]);
      expect(r.code, `${row.name} ${spelling}`).toBe(0);
      expect(r.stdout).toMatch(/^usage: /m);
      expect(r.stderr).toBe('');
    }
  });

  it('rejects an unknown flag with exit 2 on stderr', async () => {
    const { main } = await load();
    const r = callMain(main, ['--definitely-not-a-real-flag']);
    expect(r.code).toBe(EXIT_USAGE);
    expect(r.stderr).toMatch(
      /unrecognized arguments: --definitely-not-a-real-flag/,
    );
    expect(r.stdout).toBe('');
  });

  it('renders usage errors argparse-faithfully', async () => {
    const { main } = await load();
    const r = callMain(main, ['--definitely-not-a-real-flag']);
    expect(r.stderr).toMatch(new RegExp(`^${row.name}: error: `));
  });

  it.each(['toString', 'constructor', 'valueOf'])(
    'rejects the inherited key --%s',
    async (key) => {
      const { main } = await load();
      const r = callMain(main, [`--${key}`, 'x']);
      expect(r.code).toBe(EXIT_USAGE);
      expect(r.stderr).toMatch(/unrecognized arguments:/);
    },
  );

  it('rejects every declared value flag left without a value', async () => {
    const { main, CLI_SPEC } = await load();
    const flags = Object.keys(CLI_SPEC?.values ?? {});
    for (const flag of flags) {
      for (const argv of [[flag], [`${flag}=`], [flag, '']]) {
        const r = callMain(main, argv);
        expect(r.code, `${row.name} ${argv.join(' ')}`).toBe(EXIT_USAGE);
        expect(r.stderr).toMatch(
          new RegExp(`argument ${flag}: expected one argument`),
        );
      }
    }
  });

  it('accepts --flag=value for every declared value flag', async () => {
    // Asserted through the parser rather than through main, because a valid
    // value sends most of these CLIs off to do real filesystem work.
    const { CLI_SPEC } = await load();
    const { createParser } = await import('../lib/parse-args.mjs');
    const parse = createParser(CLI_SPEC);
    const sample = (def: any) => (def.type === 'int' ? '7' : 'some-value');
    // Every required flag has to be present or the parse fails for a reason
    // that has nothing to do with the spelling under test.
    const baseline: string[] = (CLI_SPEC?.required ?? []).map(
      (flag: string) => `${flag}=${sample(CLI_SPEC.values[flag])}`,
    );
    for (const [flag, def] of Object.entries<any>(CLI_SPEC?.values ?? {})) {
      const value = sample(def);
      const argv = [
        ...baseline.filter((a) => !a.startsWith(`${flag}=`)),
        `${flag}=${value}`,
      ];
      const r = parse(argv);
      expect(r.error, `${row.name} ${argv.join(' ')}`).toBeNull();
      expect(r.opts[def.key]).toBe(def.type === 'int' ? 7 : value);
    }
  });

  it('honours the same contract when actually spawned', async () => {
    // The in-process assertions above all import the module; only a real spawn
    // proves the shebang, the exec bit, and the process-exit wiring agree.
    const help = spawnSync(row.cli, ['--help'], { encoding: 'utf8' });
    expect(help.status, `${row.name} --help: ${help.stderr}`).toBe(0);
    expect(help.stdout).toMatch(/^usage: /m);

    const bogus = spawnSync(row.cli, ['--definitely-not-a-real-flag'], {
      encoding: 'utf8',
    });
    expect(bogus.status).toBe(EXIT_USAGE);
    expect(bogus.stderr).toMatch(/unrecognized arguments:/);
  });

  it('runs main when reached through a symlink or a URL-encoded path (#1182)', () => {
    // A hand-built `file://${argv[1]}` guard is false for both, and the CLI
    // then printed nothing and exited 0: a silent false green for any caller
    // that treats exit 0 as "scanned, no findings".
    const skillsRoot = path.join(HERE, '..');
    const rel = path.relative(skillsRoot, row.cli);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-main-'));
    const link = path.join(tmp, 'with space');
    fs.symlinkSync(skillsRoot, link, 'dir');
    try {
      const cases: Array<[string, string[]]> = [
        // argv[1] is the link; import.meta.url is the resolved real file.
        ['symlink', [path.join(link, rel), '--help']],
        // The link is kept, so import.meta.url carries `with%20space`.
        [
          'url-encoded',
          ['--preserve-symlinks-main', path.join(link, rel), '--help'],
        ],
      ];
      for (const [label, args] of cases) {
        const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
        expect(r.status, `${row.name} via ${label}: ${r.stderr}`).toBe(0);
        expect(r.stdout, `${row.name} via ${label} printed nothing`).toMatch(
          /^usage: /m,
        );
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('a --json payload larger than the pipe buffer survives (#791)', () => {
  // The static assertion above pins the shape; this one proves the shape is
  // what actually mattered. Measured against the pre-fix code on this machine:
  // the payload below is 175271 bytes, and `process.exit` delivered exactly
  // 131072 of them -- a truncated document, exit status 0.
  //
  // One CLI carries the behavioural case rather than all seven: the corpus has
  // to trip a real rule to produce a large findings array, and the tear-down
  // being tested is identical wiring in every row.
  const BLACKHAWK = ROWS.find((r) => r.name === 'canary-blackhawk');
  const PIPE_BUFFER_BYTES = 131072;

  it('has a CLI to measure (a missing row would vacuously pass)', () => {
    expect(BLACKHAWK, 'canary-blackhawk must be discoverable').toBeDefined();
  });

  it('emits the whole document through a pipe, not the first 128KB', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-791-'));
    try {
      // Each file trips BH002-real-delay once, so findings scale with N.
      for (let i = 0; i < 400; i++) {
        fs.writeFileSync(
          path.join(dir, `sample-${i}.test.ts`),
          `import { it } from 'vitest';\nit('waits ${i}', async () => {\n  await new Promise((r) => setTimeout(r, 1000));\n});\n`,
        );
      }

      const run = spawnSync(BLACKHAWK!.cli, ['--json', dir], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });

      expect(run.status, run.stderr).toBe(0);
      // Guards the guard: a corpus that stopped producing a large payload
      // would let the truncation bug back in without failing anything.
      expect(
        run.stdout.length,
        'corpus no longer exceeds the pipe buffer -- the assertion below is vacuous',
      ).toBeGreaterThan(PIPE_BUFFER_BYTES);

      const parsed = JSON.parse(run.stdout);
      expect(parsed.summary.files_scanned).toBe(400);
      expect(parsed.findings.length).toBe(400);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * Docs pinned to behavior (#966). #958 made these three exit 2 on an
 * unresolvable path, and their SKILL.md files kept documenting only 0/1/3, so
 * a CI wrapper author could not learn the usage-error code from the docs.
 * Each row asserts both halves: the CLI emits the code, and the doc's
 * exit-code table has a `2` row that names the missing path.
 */
describe.each(['canary-savant', 'canary-blackhawk', 'canary-cassandra'])(
  '%s documents exit 2 for an unresolvable path',
  (name) => {
    const dir = path.join(SKILL_ROOT, name.replace(/^canary-/, ''));

    it('the CLI returns EXIT_USAGE on a missing path', () => {
      const src = fs.readFileSync(
        path.join(dir, 'scripts', 'main.mjs'),
        'utf8',
      );
      expect(src).toMatch(
        /path not found[^\n]*\n\s*(?:\/\/[^\n]*\n\s*)?return EXIT_USAGE/,
      );
    });

    it('SKILL.md has an exit-code row for 2 naming the missing path', () => {
      const md = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
      expect(md).toMatch(/^\|\s*`?2`?\s*\|[^\n]*path[^\n]*not found/im);
    });
  },
);
