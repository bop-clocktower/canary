#!/usr/bin/env node
// Canary brand assets, derived from the painted masters in
// docs/branding/source/. The masters are the design: this script only cuts
// each app-icon tile out of its white background, masks its rounded corners
// to transparent, and resizes. It never redraws anything.
//
// Writes:
//   docs/branding/mascot/canary-<mood>.png   512 px, one per mood
//   docs/branding/mascot/moods.png           all seven in a row, for docs
//   docs/branding/characters/<name>.png      512 px skill/character icons
//   docs/branding/emoji/<emoji>.png          128 px Slack emoji
//   docs/assets/icon.png                     512 px app icon (watching)
//   docs/assets/favicon.png, site-kit mark   64 px head crop: the full tile is
//                                            unreadable below ~48 px
//
// Usage:
//   NODE_PATH=<a node_modules with sharp> node scripts/brand-assets.mjs
// Without sharp it writes nothing and exits 2.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isMain } from './lib/is-main.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const out = (...p) => path.join(ROOT, ...p);
const SOURCE = 'docs/branding/source';

// mood → Slack emoji name. The names are stable: messages already use them.
const MOODS = {
  watching: 'canary',
  'all-clear': 'canary-pass',
  cry: 'canary-cry',
  'uh-oh': 'canary-flaky',
  dashing: 'canary-running',
  'locked-on': 'canary-locked-on',
  napping: 'canary-skip',
};
const CHARACTERS = [
  'canary-cry',
  'blackhawk',
  'katana',
  'guardian',
  'cassandra',
  'oracle',
  'huntress',
  'black-alice',
];
// The head of the watching master, as a fraction of its tile: crest to chin.
const HEAD = { left: 0.2, top: 0.07, size: 0.6 };

// Find the dark tile on the light background, and the radius of its rounded
// corners: on a circular corner of radius r the first dark pixel along the
// diagonal sits r(1 - 1/sqrt 2) in from each edge.
async function findTile(sharp, file) {
  const { data, info } = await sharp(file)
    .flatten({ background: '#ffffff' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const dark = (x, y) => {
    const i = (y * info.width + x) * info.channels;
    return data[i] + data[i + 1] + data[i + 2] < 200;
  };
  let [x0, y0, x1, y1] = [info.width, info.height, 0, 0];
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (dark(x, y))
        [x0, y0, x1, y1] = [
          Math.min(x0, x),
          Math.min(y0, y),
          Math.max(x1, x),
          Math.max(y1, y),
        ];
  let gap = 0;
  while (!dark(x0 + gap, y0 + gap)) gap++;
  const size = Math.min(x1 - x0, y1 - y0);
  return { left: x0, top: y0, size, radius: gap / (1 - Math.SQRT1_2) };
}

// The tile, cut out with transparent rounded corners. A 2 px inset drops the
// anti-aliased fringe where the tile met the white background.
async function cutTile(sharp, file) {
  const t = await findTile(sharp, file);
  const inset = 2;
  const s = t.size - inset * 2;
  const r = Math.max(0, t.radius - inset);
  const mask = `<svg width="${s}" height="${s}"><rect width="${s}" height="${s}" rx="${r}" fill="#fff"/></svg>`;
  return sharp(file)
    .extract({ left: t.left + inset, top: t.top + inset, width: s, height: s })
    .ensureAlpha()
    .composite([{ input: Buffer.from(mask), blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function headCrop(sharp, tile) {
  const { width } = await sharp(tile).metadata();
  const s = Math.round(width * HEAD.size);
  const mask = `<svg width="${s}" height="${s}"><rect width="${s}" height="${s}" rx="${s * 0.22}" fill="#fff"/></svg>`;
  return sharp(tile)
    .extract({
      left: Math.round(width * HEAD.left),
      top: Math.round(width * HEAD.top),
      width: s,
      height: s,
    })
    .composite([{ input: Buffer.from(mask), blend: 'dest-in' }])
    .png()
    .toBuffer();
}

function makeWriter(sharp) {
  const written = [];
  const png = async (buf, px, rel) => {
    fs.mkdirSync(path.dirname(out(rel)), { recursive: true });
    await sharp(buf)
      .resize(px, px)
      .png({ compressionLevel: 9, palette: true, quality: 95, dither: 1 })
      .toFile(out(rel));
    written.push(rel);
  };
  return { png, written };
}

async function moodSheet(sharp, tiles) {
  const t = 160;
  const gap = 16;
  const parts = await Promise.all(
    tiles.map(async (buf, i) => ({
      input: await sharp(buf).resize(t, t).toBuffer(),
      left: i * (t + gap),
      top: 0,
    })),
  );
  return sharp({
    create: {
      width: tiles.length * (t + gap) - gap,
      height: t,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(parts)
    .png()
    .toBuffer();
}

async function writeMoods(sharp, w) {
  const tiles = [];
  for (const [mood, emoji] of Object.entries(MOODS)) {
    const tile = await cutTile(sharp, out(SOURCE, `mood-${mood}.jpg`));
    tiles.push(tile);
    await w.png(tile, 512, `docs/branding/mascot/canary-${mood}.png`);
    await w.png(tile, 128, `docs/branding/emoji/${emoji}.png`);
  }
  const sheet = await moodSheet(sharp, tiles);
  fs.writeFileSync(out('docs/branding/mascot/moods.png'), sheet);
  w.written.push('docs/branding/mascot/moods.png');
  return tiles[0];
}

async function writeMarks(sharp, w, watching) {
  await w.png(watching, 512, 'docs/assets/icon.png');
  const head = await headCrop(sharp, watching);
  await w.png(head, 64, 'docs/assets/favicon.png');
  await w.png(head, 64, 'agents/skills/lib/site-kit/mark.png');
}

async function main() {
  let sharp;
  try {
    sharp = createRequire(import.meta.url)('sharp');
  } catch {
    console.error(
      'brand-assets: sharp not found; set NODE_PATH to a node_modules that has it. Nothing written.',
    );
    process.exitCode = 2;
    return;
  }
  const w = makeWriter(sharp);
  const watching = await writeMoods(sharp, w);
  for (const name of CHARACTERS)
    await w.png(
      await cutTile(sharp, out(SOURCE, `char-${name}.jpg`)),
      512,
      `docs/branding/characters/${name}.png`,
    );
  await writeMarks(sharp, w, watching);
  console.log(`brand-assets: wrote ${w.written.length} file(s)`);
}

const USAGE =
  'usage: NODE_PATH=<node_modules with sharp> node scripts/brand-assets.mjs   (no options)';
if (isMain(import.meta.url)) {
  if (process.argv.length > 2) {
    console.error(USAGE);
    process.exit(2);
  }
  await main();
}
