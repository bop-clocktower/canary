#!/usr/bin/env node
// Canary mascot generator: the single source for every mascot asset.
//
// Writes the seven-mood master set to docs/branding/mascot/ (SVG, plus
// 1024 px and 128 px PNGs), the Slack emoji to docs/branding/emoji/ under
// their stable :canary-*: names, and the "watching" bird to every place that
// shows the mark (site-kit header, favicon, README icon).
//
// SVG needs nothing. PNGs need `sharp`, which is not a Canary dependency:
//   node scripts/brand-mascot.mjs                          SVG only, exits 2
//   NODE_PATH=<a node_modules with sharp> node scripts/brand-mascot.mjs
// A run without sharp leaves the PNGs from the last full run in place and
// prints which files it did not refresh, so a stale raster is never silent.
//
// The mascot is Dinah. Design: docs/branding/brand-kit.md. The bird is an
// original design (round body, two-point crest, domino mask); keep it that way.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isMain } from './lib/is-main.mjs';
import { MOODS, moodSheet, svgFor } from './lib/mascot-art.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const out = (...p) => path.join(ROOT, ...p);

async function loadSharp() {
  try {
    return createRequire(import.meta.url)('sharp');
  } catch {
    return null;
  }
}

// Writes files under the repo root and keeps a tally, so the run can say
// exactly what it refreshed and what it could not.
function makeWriter(sharp) {
  const written = [];
  const skipped = [];
  const ensureDir = (rel) =>
    fs.mkdirSync(path.dirname(out(rel)), { recursive: true });
  const write = (rel, data) => {
    ensureDir(rel);
    fs.writeFileSync(out(rel), data);
    written.push(rel);
  };
  const png = async (svg, px, rel) => {
    if (!sharp) return void skipped.push(rel);
    ensureDir(rel);
    await sharp(Buffer.from(svg), { density: px * 0.75 })
      .resize(px, px)
      .png({ compressionLevel: 9 })
      .toFile(out(rel));
    written.push(rel);
  };
  return { write, png, written, skipped };
}

// Each mood: master SVG, 1024 px PNG, and its Slack emoji.
async function writeMoods(w) {
  for (const [mood, m] of Object.entries(MOODS)) {
    const svg = svgFor(mood);
    w.write(`docs/branding/mascot/canary-${mood}.svg`, svg);
    await w.png(svg, 1024, `docs/branding/mascot/canary-${mood}-1024.png`);
    await w.png(svg, 128, `docs/branding/emoji/${m.emoji}.png`);
  }
  w.write('docs/branding/mascot/moods.svg', moodSheet());
}

// The mark: Dinah watching, wherever the brand icon shows.
const MARKS = [
  'agents/skills/lib/site-kit/mark.svg',
  'docs/assets/favicon.svg',
  'docs/assets/icon-gold.svg',
];

function report(w) {
  console.log(`brand-mascot: wrote ${w.written.length} file(s)`);
  if (!w.skipped.length) return;
  console.log(
    `brand-mascot: sharp not found, so ${w.skipped.length} PNG(s) were NOT refreshed and may be stale:`,
  );
  for (const s of w.skipped) console.log(`  ${s}`);
  process.exitCode = 2;
}

async function main() {
  const w = makeWriter(await loadSharp());
  await writeMoods(w);
  const mark = svgFor('watching', 64);
  for (const rel of MARKS) w.write(rel, mark);
  report(w);
}

const USAGE =
  'usage: node scripts/brand-mascot.mjs   (no options; writes every mascot asset)';
if (isMain(import.meta.url)) {
  if (process.argv.length > 2) {
    console.error(USAGE);
    process.exitCode = 2;
  } else await main();
}
