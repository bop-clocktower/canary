/**
 * coverage-map is Tier-0 (wildcat CLI section, criterion 15): no model
 * import, no network, no secrets. Two scans: every module under
 * ts/src/coverage-map/ directly, and the whole runtime import closure from
 * coverage-map/cli.ts, which since P2 runs history/ and util/ code too.
 * Type-only imports are skipped: they are erased and run nothing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'coverage-map',
);
const MODEL = [
  /^@anthropic-ai\//,
  /^openai$/,
  /^@openai\//,
  /^@google\/(generative-ai|genai)$/,
  /^@google-cloud\/vertexai$/,
  /^@mistralai\//,
  /^cohere-ai$/,
  /^ollama$/,
  /^langchain$/,
  /^@langchain\//,
  /^ai$/,
];
const NETWORK = [
  /^(node:)?(http|https|http2|net|tls|dgram|dns)$/,
  /^undici$/,
  /^axios$/,
  /^node-fetch$/,
  /^@supabase\//,
];

const sources = readdirSync(DIR, { recursive: true, encoding: 'utf-8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts'))
  .map((f) => ({ f, text: readFileSync(join(DIR, f), 'utf-8') }));
const specifiers = sources.flatMap(({ f, text }) =>
  [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => ({
    f,
    spec: m[1] ?? '',
  })),
);

describe('coverage-map is Tier-0', () => {
  it('scans a non-zero set of modules', () => {
    expect(sources.length).toBeGreaterThanOrEqual(34);
    expect(specifiers.length).toBeGreaterThan(0);
  });

  it('imports no model SDK', () => {
    expect(
      specifiers.filter(({ spec }) => MODEL.some((re) => re.test(spec))),
    ).toEqual([]);
  });

  it('imports no network module and calls no global fetch', () => {
    expect(
      specifiers.filter(({ spec }) => NETWORK.some((re) => re.test(spec))),
    ).toEqual([]);
    expect(
      sources.filter(({ text }) => /\bfetch\s*\(/.test(text)).map(({ f }) => f),
    ).toEqual([]);
  });

  it('reads the environment only in tree.ts, to drop GIT_* before git', () => {
    expect(
      sources.filter(({ text }) => /process\.env/.test(text)).map(({ f }) => f),
    ).toEqual(['inputs/tree.ts']);
  });
});

const SRC = join(DIR, '..');
/** A runtime import or re-export; `import type` / `export type` are erased. */
const RUNTIME =
  /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm;
const DYNAMIC = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every module reachable at runtime from `entry`, relative to ts/src. */
function closure(entry: string): {
  files: Map<string, string>;
  externals: Set<string>;
  unresolved: string[];
} {
  const files = new Map<string, string>();
  const externals = new Set<string>();
  const unresolved: string[] = [];
  const queue = [join(SRC, entry)];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const rel = file.slice(SRC.length + 1).replaceAll('\\', '/');
    if (files.has(rel)) continue;
    const text = readFileSync(file, 'utf-8');
    files.set(rel, text);
    for (const m of [...text.matchAll(RUNTIME), ...text.matchAll(DYNAMIC)]) {
      const spec = m[1] ?? '';
      if (!spec.startsWith('.')) {
        externals.add(spec);
        continue;
      }
      const next = resolve(dirname(file), spec).replace(/\.js$/, '.ts');
      if (existsSync(next)) queue.push(next);
      else unresolved.push(`${rel} -> ${spec}`);
    }
  }
  return { files, externals, unresolved };
}

/** The only modules in the closure allowed to read the environment, and why. */
const ENV_READERS: Readonly<Record<string, string>> = {
  'core/ignored-paths.ts': 'drops GIT_* before running git',
  'coverage-map/inputs/tree.ts': 'drops GIT_* before running git',
  'util/redact.ts':
    'redacts env values out of failure text; reads no secret it needs',
};

describe('the coverage-map report closure is Tier-0 (criterion 15)', () => {
  const c = closure('coverage-map/cli.ts');
  const paths = [...c.files.keys()].sort();

  it('walks a non-zero closure that includes the P2 readers', () => {
    expect(c.unresolved).toEqual([]);
    expect(paths.length).toBeGreaterThanOrEqual(55);
    expect(paths).toEqual(
      expect.arrayContaining([
        'coverage-map/ci/wired.ts',
        'coverage-map/results/collect.ts',
        'history/run-recorder.ts',
        'history/ndjson-store.ts',
      ]),
    );
  });

  it('imports no model SDK and no network module anywhere in the closure', () => {
    const bad = [...c.externals].filter((s) =>
      [...MODEL, ...NETWORK].some((re) => re.test(s)),
    );
    expect(bad).toEqual([]);
  });

  it('calls no global fetch anywhere in the closure', () => {
    expect(
      paths.filter((p) => /\bfetch\s*\(/.test(c.files.get(p) ?? '')),
    ).toEqual([]);
  });

  it('never reaches the remote history store or its secret', () => {
    expect(paths.filter((p) => /(^|\/)store\.ts$|supabase/.test(p))).toEqual(
      [],
    );
    expect(
      paths.filter((p) =>
        (c.files.get(p) ?? '').includes('CANARY_HISTORY_DB_URL'),
      ),
    ).toEqual([]);
  });

  it('reads the environment only in the listed modules', () => {
    expect(
      paths.filter((p) => /process\.env/.test(c.files.get(p) ?? '')),
    ).toEqual(Object.keys(ENV_READERS).sort());
  });
});
