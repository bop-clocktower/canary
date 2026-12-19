#!/usr/bin/env node
// demo-feed -- a canary.site/1 feed for a made-up birdhouse shop (#1151, S11).
//
//   node scripts/demo-feed.mjs --out <file> [--now <iso>]
//
// It shows every state a panel can: passing, failing, flaky, dark, never
// reported, cancelled, missing a shard, an expired and a current quarantine,
// an untested feature, unmapped tests, tag groups, and a measure nobody
// assessed. Dates are relative to --now (the clock by default), so a demo built
// today is not dark tomorrow; the same --now gives the same bytes. The feed
// says `sample: true`, which is what puts the banner on its page.
//
// Not shipped to npm: a demo belongs to the showcase, not to consumers.
//
// Exit: 0 written · 1 cannot write, or the feed is invalid · 2 usage.

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { validateText } from '../agents/skills/lib/contracts/document.mjs';
import { demoFeed } from './lib/demo-shop.mjs';
import { isMain } from './lib/is-main.mjs';

const USAGE = 'usage: node scripts/demo-feed.mjs --out <file> [--now <iso>]';

/** UTC only, so the same --now is the same instant on every machine. */
const ISO_UTC = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/;

/** The instant `text` names, or NaN; Date.parse rolls 30 February over. */
function parseNow(text) {
  const ms = ISO_UTC.test(text) ? Date.parse(text) : NaN;
  if (!Number.isFinite(ms)) return NaN;
  return new Date(ms).toISOString().startsWith(text.slice(0, 10)) ? ms : NaN;
}

function readArgs(argv) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { out: { type: 'string' }, now: { type: 'string' } },
    });
    const now = values.now === undefined ? Date.now() : parseNow(values.now);
    if (!values.out) return { error: '--out is required' };
    if (!Number.isFinite(now))
      return { error: '--now is not a UTC date, e.g. 2026-12-19T06:00:00Z' };
    return { out: values.out, now };
  } catch (exc) {
    return { error: exc.message };
  }
}

export function main(argv) {
  const { out, now, error } = readArgs(argv);
  if (error) {
    console.error(`demo-feed: ${error}\n${USAGE}`);
    return 2;
  }
  const text = JSON.stringify(demoFeed(now)) + '\n';
  const { valid, errors } = validateText(text, { layer: 'site' });
  if (!valid) {
    for (const e of errors) console.error(`demo-feed: ${e.path}: ${e.message}`);
    return 1;
  }
  try {
    writeFileSync(out, text);
  } catch (exc) {
    console.error(`demo-feed: cannot write ${out}: ${exc.message}`);
    return 1;
  }
  console.log(`demo-feed: wrote ${out}`);
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
