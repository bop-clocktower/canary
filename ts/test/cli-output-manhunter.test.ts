/**
 * `canary manhunter` prints, and with `--out` writes, a Markdown dossier whose
 * release name, reasons, facts and paths come from the repository (#2000,
 * phase 2 of #1966). A hostile value must reach neither the terminal nor the
 * file raw, and must not start a Markdown line of its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderDossier } from '../src/analysis/manhunter/render.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
} from './hostile-text-testkit.js';

async function inTmp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkTmp();
  try {
    return await fn(dir);
  } finally {
    rmTmp(dir);
  }
}

describe('manhunter (#2000)', () => {
  it('prints a hostile release name inert', async () => {
    const res = await inTmp((root) =>
      invokeCanary(['manhunter', '--root', root, '--release', HOSTILE]),
    );
    expect(res.stdout).toContain('# Release quality dossier: evil');
    expectInert(res.stdout);
  });

  it('writes a hostile release name inert to --out', async () => {
    const md = await inTmp(async (root) => {
      const out = join(root, 'dossier.md');
      await invokeCanary([
        'manhunter',
        ...['--root', root, '--release', HOSTILE, '--out', out],
      ]);
      return readFileSync(out, 'utf-8');
    });
    expect(md).toContain('# Release quality dossier: evil');
    expectInert(md);
  });

  it('verify prints a hostile dossier path inert', async () => {
    const res = await invokeCanary(['manhunter', 'verify', HOSTILE]);
    expect(res.code).toBe(2);
    expectInert(res.stderr);
  });

  it('prints a normal release name unchanged', async () => {
    const res = await inTmp((root) =>
      invokeCanary(['manhunter', '--root', root, '--release', 'v1.2.3']),
    );
    expect(res.stdout).toContain('# Release quality dossier: v1.2.3');
  });
});

describe('manhunter dossier Markdown (#2000)', () => {
  // Every repository-derived field planted with live Markdown: a mention, an
  // issue reference, a link, raw HTML and a table break.
  // MD_PROBE plus a table-cell break, which a report table must also hold.
  const M = `${MD_PROBE} | cell |`;
  const dossier = renderDossier({
    schemaVersion: 1,
    release: M,
    verdict: 'incomplete',
    counts: { fed: 1, dark: 1, excluded: 0 },
    generatedAt: '2026-12-22T00:00:00Z',
    digest: 'a'.repeat(64),
    worthYourEyes: [{ section: 'quarantine', text: M }],
    sections: [
      {
        id: 'quarantine',
        title: M,
        status: 'dark',
        reason: M,
        sources: [{ path: 'a``b\nc', sha256: null }],
        denominator: M,
        facts: [M, M],
        eyes: [],
      },
    ],
  });

  it('leaves no live mention, issue ref, link, HTML or table break', () => {
    expectInertMarkdown(dossier);
  });

  it('fences a path longer than any backtick run inside it', () => {
    expect(dossier).toContain('```a``b c```');
  });
});
