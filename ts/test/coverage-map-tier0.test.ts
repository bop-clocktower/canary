/**
 * coverage-map is Tier-0 (wildcat CLI section, criterion 15): no model
 * import, no network, no secrets. Scans every module under
 * ts/src/coverage-map/ and its subdirectories directly. P2 extends this to
 * the import closure.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
    expect(sources.length).toBeGreaterThanOrEqual(17);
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
