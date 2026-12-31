#!/usr/bin/env node
// landing-bundle -- the landing page with its fonts and images beside it.
//
//   node scripts/landing-bundle.mjs --out <dir> [--page <file>]
//
// docs/landing/index.html links to files elsewhere in the repo, so it opens
// from a checkout. A deploy publishes one directory, so this copies each of
// those files to <dir>/assets/ and points the page at the copy.
//
// Checked before anything is written, since each would be a broken image on the
// public site: a missing file, a path left pointing outside the page, and a file
// beside the page that nothing was seen to use.
//
// Exit: 0 written · 1 cannot bundle · 2 usage.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { isMain } from './lib/is-main.mjs';

const USAGE =
  'usage: node scripts/landing-bundle.mjs --out <dir> [--page <file>]';
const PAGE = join(import.meta.dirname, '..', 'docs', 'landing', 'index.html');

/**
 * A src, href, data-*-src or CSS url() that is not a #fragment, /root path or
 * scheme:. Other forms, such as srcset or a path a script builds, are not seen.
 * plan() fails on those instead.
 */
const LOCAL_REF = /(\b(?:src|href)="|\burl\(['"]?)(?![#/]|[a-z]+:)([^"')]+)/g;

/** The licence texts beside a font. Its licence asks that they go with it. */
const licencesFor = (file) =>
  file.endsWith('.woff2')
    ? readdirSync(dirname(file))
        .filter((name) => /^OFL.*\.txt$/.test(name))
        .map((name) => join(dirname(file), name))
    : [];

/** The rewritten page, and the source of each file in assets/ by name. */
export function plan(page) {
  const sources = new Map();
  const add = (file) => {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile())
      throw new Error(`${file} is not a file`);
    const name = basename(file);
    const other = sources.get(name) ?? file;
    if (other !== file)
      throw new Error(`${other} and ${file} are both named ${name}`);
    sources.set(name, file);
    return name;
  };
  const html = readFileSync(page, 'utf8').replace(
    LOCAL_REF,
    (_all, before, ref) => {
      const file = resolve(dirname(page), ref);
      const name = add(file);
      licencesFor(file).forEach(add);
      return `${before}assets/${name}`;
    },
  );
  const missed = /\S*\.\.\/\S*/.exec(html);
  if (missed) throw new Error(`${missed[0]} still points outside the page`);
  const used = new Set([resolve(page), ...sources.values()]);
  const unseen = readdirSync(dirname(page)).find(
    (name) => !name.startsWith('.') && !used.has(resolve(dirname(page), name)),
  );
  if (unseen)
    throw new Error(`${unseen} is beside the page, but no link to it was seen`);
  return { html, sources };
}

function bundle(page, out) {
  const { html, sources } = plan(page);
  if (existsSync(out) && readdirSync(out).length)
    throw new Error(`${out} is not empty`);
  mkdirSync(join(out, 'assets'), { recursive: true });
  for (const [name, file] of sources)
    copyFileSync(file, join(out, 'assets', name));
  writeFileSync(join(out, 'index.html'), html);
  return sources.size;
}

function readArgs(argv) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { out: { type: 'string' }, page: { type: 'string' } },
    });
    return values.out ? values : { error: '--out is required' };
  } catch (exc) {
    return { error: exc.message };
  }
}

export function main(argv) {
  const { out, page = PAGE, error } = readArgs(argv);
  if (error) {
    console.error(`landing-bundle: ${error}\n${USAGE}`);
    return 2;
  }
  try {
    const count = bundle(page, out);
    console.log(`landing-bundle: wrote ${out} with ${count} asset(s)`);
    return 0;
  } catch (exc) {
    console.error(`landing-bundle: ${exc.message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
