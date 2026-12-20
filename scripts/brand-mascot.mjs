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
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { isMain } from './lib/is-main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (...p) => path.join(ROOT, ...p);

// Brand tokens. Flaky amber is the kit's sixth status colour.
export const C = {
  canary: '#F7C325',
  charcoal: '#121214',
  paper: '#F6F3EA',
  pass: '#2FD27A',
  alert: '#E5484D',
  idle: '#8C8C94',
  flaky: '#F59E2B',
};
const INK = '#0E0E10';
const BEAK = '#F59A3C';
const BEAKD = '#DD6B25';
const LEG = '#F08A2E';

const defs = `<defs>
  <radialGradient id="body" cx=".38" cy=".28" r=".8"><stop offset="0" stop-color="#FFE68A"/><stop offset=".5" stop-color="${C.canary}"/><stop offset="1" stop-color="#DDA00F"/></radialGradient>
  <radialGradient id="belly" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#FFFBE6"/><stop offset="1" stop-color="#FBE6A0"/></radialGradient>
  <linearGradient id="wing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FCD650"/><stop offset="1" stop-color="#D3960F"/></linearGradient>
  <linearGradient id="crest" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#F3BB22"/><stop offset="1" stop-color="#FFDB62"/></linearGradient>
  <filter id="gray"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="linear" slope=".85" intercept=".05"/><feFuncG type="linear" slope=".85" intercept=".05"/><feFuncB type="linear" slope=".85" intercept=".07"/></feComponentTransfer></filter>
  <clipPath id="tile"><rect width="128" height="128" rx="28"/></clipPath>
</defs>`;

// The rings are the Cry: concentric, coloured by status.
const rings = (cx, cy, col) =>
  [34, 45, 56]
    .map(
      (r, i) =>
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="2.6" opacity="${[1, 0.75, 0.5][i]}"/>`,
    )
    .join('');

// ---- parts, drawn around the bird's centre (0,0) ----
const crest = `<path d="M-5 -26 C-10 -34 -9 -42 -4 -46 C1 -40 3 -33 2 -27 Z" fill="url(#crest)"/>
  <path d="M3 -27 C5 -35 10 -41 15 -43 C15 -36 12 -30 9 -25 Z" fill="url(#crest)"/>`;
const bodyShape = `<path d="M0 -30 C18 -30 28 -16 28 2 C28 20 16 30 0 30 C-16 30 -28 20 -28 2 C-28 -16 -18 -30 0 -30 Z" fill="url(#body)"/>
  <ellipse cx="0" cy="13" rx="16" ry="14.5" fill="url(#belly)"/>
  <ellipse cx="-10" cy="-21" rx="9" ry="4.5" transform="rotate(-28 -10 -21)" fill="#fff" opacity=".35"/>`;
const leg = (
  x,
  ang = 0,
) => `<g transform="translate(${x} 27) rotate(${ang})" stroke="${LEG}" stroke-width="3.2" stroke-linecap="round" fill="none">
  <path d="M0 0 L0 12 M0 12 L-5 15 M0 12 L5 15 M0 12 L0 16"/></g>`;
// Glossy wing pad tucked against the body. side: -1 left, 1 right.
const wingPad = (
  side,
  { x, y = 6, rot = 0, s = 1 } = {},
) => `<g transform="translate(${x ?? side * 25} ${y}) rotate(${rot}) scale(${side * -1 * s} ${s})">
  <path d="M1 -15 C-8 -13 -12 0 -10 10 C-8 18 2 21 7 14 C10 6 8 -9 1 -15 Z" fill="url(#wing)" stroke="#C48A0C" stroke-width="1"/>
  <path d="M-7 3 Q-2 8 4 6 M-6 9 Q-1 14 4 11" fill="none" stroke="#A8740A" stroke-width="1.6" stroke-linecap="round" opacity=".75"/>
  <path d="M-4 -9 Q-8 -1 -7 5" fill="none" stroke="#FFEA90" stroke-width="2" stroke-linecap="round" opacity=".75"/></g>`;

// Domino mask: hugs the eyes and tapers to points just inside the face's edge.
// The top edge carries the mood.
const MASK = {
  watch:
    'M-24.5 -9 Q-21 -17 -12 -15.5 Q-5 -14.5 0 -10.5 Q5 -14.5 12 -15.5 Q21 -17 24.5 -9 Q24 -1 18.5 2.5 Q11 6.5 4 3 Q0 1.5 -4 3 Q-11 6.5 -18.5 2.5 Q-24 -1 -24.5 -9 Z',
  worried:
    'M-24.5 -5 Q-20 -12 -11 -14.5 Q-4 -16 0 -15.5 Q4 -16 11 -14.5 Q20 -12 24.5 -5 Q24 2 18.5 4.5 Q11 8 4 4.5 Q0 3 -4 4.5 Q-11 8 -18.5 4.5 Q-24 2 -24.5 -5 Z',
  fierce:
    'M-24.5 -13 Q-17 -16 -9 -12.5 Q-3 -10 0 -6.5 Q3 -10 9 -12.5 Q17 -16 24.5 -13 Q24.5 -1 18.5 2.5 Q11 6.5 4 3 Q0 1.5 -4 3 Q-11 6.5 -18.5 2.5 Q-24.5 -1 -24.5 -13 Z',
};
const maskEl = (k) => `<path d="${MASK[k]}" fill="${INK}"/>
  <path d="M-19 -12.5 Q-13 -14.5 -7 -12.5" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity=".18"/>`;
const eye = (
  x,
  y,
  [px, py] = [1, 0],
  r = 7.2,
) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r + 0.6}" fill="#fff"/>
  <circle cx="${x + px}" cy="${y + py}" r="${r * 0.5}" fill="${INK}"/><circle cx="${x + px + 1.3}" cy="${y + py - 1.4}" r="1.3" fill="#fff"/>`;
const happyEye = (
  x,
  y,
) => `<ellipse cx="${x}" cy="${y}" rx="7" ry="7.4" fill="#fff"/>
  <path d="M${x - 4.5} ${y + 2.5} Q${x} ${y - 5} ${x + 4.5} ${y + 2.5}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
const sleepyEye = (
  x,
  y,
) => `<ellipse cx="${x}" cy="${y}" rx="7" ry="7.4" fill="#fff"/>
  <path d="M${x - 4.5} ${y - 1} Q${x} ${y + 4} ${x + 4.5} ${y - 1}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;

const BEAKS = {
  closed: `<path d="M-5.5 5 L0 3 L5.5 5 L0 7.5 Z" fill="${BEAK}"/><path d="M-5.5 5 L0 7.5 L5.5 5 L0 11.5 Z" fill="${BEAKD}"/>`,
  smile: `<path d="M-6 5 L0 2.5 L6 5 L0 7 Z" fill="${BEAK}"/><path d="M-5.5 7 Q0 15 5.5 7 Z" fill="#8E2A2A"/><path d="M-3 10 Q0 13 3 10 Z" fill="#E87070"/>`,
  scream: `<path d="M-6 3.5 L0 0.5 L6 3.5 L0 5.5 Z" fill="${BEAK}"/><ellipse cx="0" cy="11" rx="7.5" ry="7.5" fill="#6E1A1E"/><path d="M-4 14 Q0 18 4 14 Q0 12 -4 14 Z" fill="#E87070"/><path d="M-5 17.5 L0 21 L5 17.5 Q0 19 -5 17.5 Z" fill="${BEAKD}"/>`,
  wobble: `<path d="M-4.5 5 L0 3.5 L4.5 5 L0 7 Z" fill="${BEAK}"/><path d="M-5 10.5 Q-2.5 8 0 10.5 Q2.5 13 5 10.5" fill="none" stroke="${BEAKD}" stroke-width="2.4" stroke-linecap="round"/>`,
};

const face = (mood, look = [1, 0]) => {
  if (mood === 'happy')
    return `${maskEl('watch')}${happyEye(-10, -4)}${happyEye(10, -4)}${BEAKS.smile}`;
  if (mood === 'sleepy')
    return `${maskEl('watch')}${sleepyEye(-10, -4)}${sleepyEye(10, -4)}${BEAKS.closed}`;
  if (mood === 'worried')
    return `${maskEl('worried')}${eye(-10, -3, [-1, 1], 7.6)}${eye(10, -3, [1, 1], 6.6)}${BEAKS.wobble}`;
  if (mood === 'scream')
    return `${maskEl('fierce')}
    <ellipse cx="-10" cy="-4" rx="7" ry="6.6" fill="#fff"/><ellipse cx="10" cy="-4" rx="7" ry="6.6" fill="#fff"/>
    <path d="M-14.5 -7.5 L-7 -4 L-14.5 -0.5 M14.5 -7.5 L7 -4 L14.5 -0.5" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>${BEAKS.scream}`;
  if (mood === 'fierce')
    return `${maskEl('fierce')}${eye(-10, -4, look)}${eye(10, -4, look)}${BEAKS.closed}`;
  return `${maskEl('watch')}${eye(-10, -4, look)}${eye(10, -4, look)}${BEAKS.closed}`;
};

// A wing with behind:true is drawn before the body, so it reads as swept back.
const bird = ({
  x = 64,
  y = 66,
  rot = 0,
  s = 1.12,
  mood = 'watch',
  look,
  wings = {},
  legs = [0, 0],
  gray = false,
  squash = [1, 1],
  crestT = '',
}) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s * squash[0]} ${s * squash[1]})"${gray ? ' filter="url(#gray)"' : ''}>
  <g transform="${crestT}">${crest}</g>${leg(-8, legs[0])}${leg(8, legs[1])}
  ${wings.L?.behind ? wingPad(-1, wings.L) : ''}${wings.R?.behind ? wingPad(1, wings.R) : ''}${bodyShape}
  ${wings.L?.behind ? '' : wingPad(-1, wings.L)}${wings.R?.behind ? '' : wingPad(1, wings.R)}
  ${face(mood, look)}</g>`;

const sparkle = (x, y, r, col) =>
  `<path d="M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r} Z" fill="${col}"/>`;
const arcs = (cx, cy, col, rs, a0, a1, w = 3) =>
  rs
    .map((r, i) => {
      const p = (a) =>
        [
          cx + r * Math.cos((a * Math.PI) / 180),
          cy + r * Math.sin((a * Math.PI) / 180),
        ]
          .map((n) => n.toFixed(1))
          .join(' ');
      return `<path d="M${p(a0)} A${r} ${r} 0 0 1 ${p(a1)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" opacity="${1 - i * 0.18}"/>`;
    })
    .join('');
const shake = (x, y, side) =>
  `<path d="M${x} ${y} q${side * 4} 5 0 10 M${x + side * 5} ${y - 3} q${side * 4} 7 0 16" fill="none" stroke="${C.paper}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`;
const shadow = (y, rx) =>
  `<ellipse cx="64" cy="${y}" rx="${rx}" ry="3.2" fill="#000" opacity=".45"/>`;
// A drawn "z" (no font dependency, so every renderer draws the same glyph).
const zee = (x, y, h, o) =>
  `<path d="M${x} ${y} h${h} l${-h} ${h} h${h}" fill="none" stroke="${C.paper}" stroke-width="${(h / 4.5).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;

export const MOODS = {
  watching: {
    label: 'Watching',
    meaning: 'Tests running',
    colour: C.canary,
    emoji: 'canary',
    draw: () => `${rings(64, 66, C.canary)}
    ${bird({ rot: 6, look: [2.4, -0.8], wings: { L: { rot: 6 }, R: { x: 31, y: 9, rot: 38 } } })}`,
  },
  'all-clear': {
    label: 'All clear',
    meaning: 'Tests passed',
    colour: C.pass,
    emoji: 'canary-pass',
    draw: () => `${rings(64, 66, C.pass)}${sparkle(22, 30, 8, C.pass)}${sparkle(108, 96, 6, C.pass)}${sparkle(104, 28, 4.5, C.pass)}
    ${shadow(110, 18)}
    ${bird({ y: 61, mood: 'happy', squash: [0.97, 1.04], legs: [32, -32], wings: { L: { x: -29, y: -13, rot: 150, s: 0.92 }, R: { x: 29, y: -13, rot: -150, s: 0.92 } } })}`,
  },
  cry: {
    label: 'Cry',
    meaning: 'Tests failed',
    colour: C.alert,
    emoji: 'canary-cry',
    draw: () => {
      // The sonic scream: the rings radiate from the open beak.
      const mx = 64;
      const my = 75;
      const waves = [16, 25, 35, 46, 58, 71]
        .map(
          (r, i) =>
            `<circle cx="${mx}" cy="${my}" r="${r}" fill="none" stroke="${C.alert}" stroke-width="${(3.6 - i * 0.35).toFixed(2)}" opacity="${(1 - i * 0.13).toFixed(2)}"/>`,
        )
        .join('');
      const burst = [-150, -120, -60, -30, 200, 340]
        .map((a) => {
          const p = (r) =>
            [
              mx + r * Math.cos((a * Math.PI) / 180),
              my - 8 + r * Math.sin((a * Math.PI) / 180),
            ]
              .map((n) => n.toFixed(1))
              .join(' ');
          return `<path d="M${p(40)} L${p(50)}" stroke="${C.paper}" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>`;
        })
        .join('');
      return `${waves}
    ${bird({ y: 63, mood: 'scream', squash: [1.05, 0.97], legs: [22, -22], crestT: 'scale(1.25 1.05)', wings: { L: { x: -27, y: 17, rot: 24, behind: true }, R: { x: 27, y: 17, rot: -24, behind: true } } })}
    ${burst}`;
    },
  },
  'uh-oh': {
    label: 'Uh oh',
    meaning: 'Flaky or unstable',
    colour: C.flaky,
    emoji: 'canary-flaky',
    draw: () => `${rings(64, 66, C.flaky)}${shake(22, 58, -1)}${shake(106, 58, 1)}
    ${bird({ y: 70, mood: 'worried', squash: [1.04, 0.95], legs: [-16, 16], wings: { L: { x: -25, y: -6, rot: 16, s: 0.95 }, R: { x: 25, y: -6, rot: -16, s: 0.95 } } })}
    <path d="M92 30 q5 8 0 11 q-5 -3 0 -11 Z" fill="#8FD3FF"/>`,
  },
  dashing: {
    label: 'Dashing',
    meaning: 'Running in parallel',
    colour: C.canary,
    emoji: 'canary-running',
    draw: () => `${[
      [10, 52, 30],
      [4, 66, 36],
      [12, 80, 26],
    ]
      .map(
        ([x, y, l]) =>
          `<path d="M${x} ${y} h${l}" stroke="${C.canary}" stroke-width="3.4" stroke-linecap="round" opacity=".7"/>`,
      )
      .join('')}
    ${arcs(70, 62, C.canary, [36, 44, 52], -30, 30, 3.2)}
    ${bird({ x: 62, y: 64, rot: 14, look: [2.5, 0], mood: 'fierce', legs: [-50, -35], wings: { L: { rot: 72, x: -31, y: -5, s: 1.15, behind: true }, R: { rot: 50, x: 24, y: 4 } } })}`,
  },
  'locked-on': {
    label: 'Locked on',
    meaning: 'Targeting a test or fix',
    colour: C.canary,
    emoji: 'canary-locked-on',
    draw: () => `${[10, 16, 22].map((r, i) => `<circle cx="100" cy="54" r="${r}" fill="none" stroke="${C.canary}" stroke-width="2.6" opacity="${1 - i * 0.25}"/>`).join('')}
    <circle cx="100" cy="54" r="3.4" fill="${C.canary}"/>
    <path d="M100 26 v8 M100 74 v8 M72 54 h8 M120 54 h8" stroke="${C.canary}" stroke-width="2.6" stroke-linecap="round"/>
    ${bird({ x: 46, y: 72, rot: 6, look: [2.6, -0.6], mood: 'fierce', wings: { L: { rot: 10 }, R: { rot: -112, x: 27, y: -2, s: 1.05 } } })}`,
  },
  napping: {
    label: 'Napping',
    meaning: 'Paused or idle',
    colour: C.idle,
    emoji: 'canary-skip',
    draw: () => `${rings(64, 66, C.idle)}
    ${bird({ y: 70, mood: 'sleepy', gray: true, rot: -10, squash: [1.05, 0.95], legs: [6, -6], wings: { L: { y: 12, rot: -14 }, R: { y: 12, rot: 14 } } })}
    ${zee(88, 26, 9, 0.85)}${zee(100, 14, 6.5, 0.6)}`,
  },
};

export const MASCOT = 'Dinah';
export const svgFor = (mood, size = 128) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${size}" height="${size}" role="img">
<title>${MASCOT}, the Canary mascot: ${MOODS[mood].label.toLowerCase()} (${MOODS[mood].meaning.toLowerCase()})</title>${defs}
<g clip-path="url(#tile)"><rect width="128" height="128" fill="${C.charcoal}"/>${MOODS[mood].draw()}</g></svg>
`;

async function loadSharp() {
  try {
    return createRequire(import.meta.url)('sharp');
  } catch {
    return null;
  }
}

async function main() {
  const sharp = await loadSharp();
  const written = [];
  const skipped = [];
  const write = (rel, data) => {
    fs.mkdirSync(path.dirname(out(rel)), { recursive: true });
    fs.writeFileSync(out(rel), data);
    written.push(rel);
  };
  const png = async (svg, px, rel) => {
    if (!sharp) return void skipped.push(rel);
    fs.mkdirSync(path.dirname(out(rel)), { recursive: true });
    await sharp(Buffer.from(svg), { density: px * 0.75 })
      .resize(px, px)
      .png({ compressionLevel: 9 })
      .toFile(out(rel));
    written.push(rel);
  };

  for (const [mood, m] of Object.entries(MOODS)) {
    const svg = svgFor(mood);
    write(`docs/branding/mascot/canary-${mood}.svg`, svg);
    await png(svg, 1024, `docs/branding/mascot/canary-${mood}-1024.png`);
    await png(svg, 128, `docs/branding/emoji/${m.emoji}.png`);
  }
  // One sheet of all seven, for docs. Each tile is a nested <svg>, but the
  // gradient ids would collide, so each tile's ids get a per-mood prefix.
  const tiles = Object.keys(MOODS).map((mood, i) => {
    const inner = svgFor(mood)
      .replace(/id="(\w+)"/g, `id="${i}$1"`)
      .replace(/url\(#(\w+)\)/g, `url(#${i}$1)`);
    return inner.replace('<svg ', `<svg x="${i * 144}" y="0" `);
  });
  write(
    'docs/branding/mascot/moods.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${7 * 144 - 16} 128" width="${7 * 144 - 16}" height="128" role="img">
<title>${MASCOT}'s seven moods: ${Object.values(MOODS)
      .map((m) => m.label.toLowerCase())
      .join(', ')}</title>
${tiles.join('')}</svg>
`,
  );
  // The mark: the watching bird wherever the brand icon shows.
  const mark = svgFor('watching', 64);
  for (const rel of [
    'agents/skills/lib/site-kit/mark.svg',
    'docs/assets/favicon.svg',
    'docs/assets/icon-gold.svg',
  ])
    write(rel, mark);

  console.log(`brand-mascot: wrote ${written.length} file(s)`);
  if (skipped.length) {
    console.log(
      `brand-mascot: sharp not found, so ${skipped.length} PNG(s) were NOT refreshed and may be stale:`,
    );
    for (const s of skipped) console.log(`  ${s}`);
    process.exitCode = 2;
  }
}

const USAGE =
  'usage: node scripts/brand-mascot.mjs   (no options; writes every mascot asset)';
if (isMain(import.meta.url)) {
  if (process.argv.length > 2) {
    console.error(USAGE);
    process.exitCode = 2;
  } else await main();
}
