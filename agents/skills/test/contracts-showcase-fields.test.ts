/**
 * The optional fields the QA site showcase adds to canary.run/1 and
 * canary.site/1 (#1151, qa-site-showcase phase 1). Absent always means "not
 * reported", so every document valid before them stays valid (criterion 1).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from 'vitest';

import { validateDocument } from '../lib/contracts/document.mjs';

type Doc = Record<string, any>;
const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'contracts',
);
const fixture = (name: string): Doc =>
  JSON.parse(
    fs.readFileSync(path.join(FIXTURES, `${name}.valid.json`), 'utf8'),
  );

/** The paths refused once `edit` has changed the valid fixture. */
function refused(layer: string, edit: (doc: Doc) => void): string[] {
  const doc = fixture(layer);
  edit(doc);
  return validateDocument(doc, { layer }).errors.map((e) => e.path);
}

describe('run: what a suite says it covers', () => {
  it('still accepts the fixture written before these fields (crit 1)', () => {
    expect(refused('run', () => {})).toEqual([]);
  });

  it('accepts a level, features (also []) and a description', () => {
    const errors = refused('run', (doc) => {
      doc.run.level = 'e2e';
      doc.results[0].features = ['checkout'];
      doc.results[0].description = 'Pays with a card saved earlier.';
      doc.results[1].features = [];
      doc.results[1].description = null;
    });
    expect(errors).toEqual([]);
  });

  it('accepts a null level: the suite has none', () => {
    expect(refused('run', (doc) => (doc.run.level = null))).toEqual([]);
  });

  it.each([
    ['a bare string', 'checkout', 'results[0].features'],
    ['a blank slug', [''], 'results[0].features[0]'],
    ['null', null, 'results[0].features'],
  ])('refuses features given as %s', (_label, features, where) => {
    const errors = refused('run', (doc) => {
      doc.results[0].features = features;
    });
    expect(errors).toEqual([where]);
  });

  it('refuses a level that is not text', () => {
    expect(refused('run', (doc) => (doc.run.level = 3))).toEqual(['run.level']);
  });

  it('refuses a blank description', () => {
    const errors = refused('run', (doc) => {
      doc.results[0].description = '';
    });
    expect(errors).toEqual(['results[0].description']);
  });
});
