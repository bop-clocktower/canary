/**
 * CLI startup banner.
 *
 * Writes raw ANSI escape codes and never strips color for a non-TTY sink, so
 * the bytes are identical whether stdout is a terminal or a captured test
 * buffer: the ESC byte as `\u{1b}`, the SGR sequences verbatim, and the
 * box-drawing glyphs as `\u{...}` escapes (ASCII-source rule). `renderBanner`
 * serves the CLI's `version` command and `--version` option.
 */

const ESC = '\u{1b}';
const RESET = `${ESC}[0m`;
const BOLD = `${ESC}[1m`;

// Brand kit palette (docs/branding/brand-kit.md), true-color SGR: Canary
// #F7C325, its shadow #DDA00F, Paper #F6F3EA, Idle #8C8C94, rule #2E2E34.
const GOLD = `${ESC}[38;2;247;195;37m`;
const AMBER = `${ESC}[38;2;221;160;15m`;
const WHITE = `${ESC}[38;2;246;243;234m`;
const MUTED = `${ESC}[38;2;140;140;148m`;
const DARK = `${ESC}[38;2;46;46;52m`;

// Bird mark (3-line ASCII-art): U+25B2 up-triangle, U+2588 full block,
// U+2580 upper-half block.
const BIRD = [
  `${GOLD}  \u{25b2}${RESET}`,
  `${GOLD} \u{25b2}\u{2588}\u{25b2}${RESET}`,
  `${AMBER}  \u{2580}${RESET}`,
];

const TAGLINE = 'test automation agent';
// U+00B7 middle dot separator.
const NETWORK = 'birds of prey network \u{00b7} clocktower voice system';
const RULE = '\u{2500}'.repeat(44); // U+2500 box drawings light horizontal

/**
 * Render the Canary startup banner as a single string (no trailing newline;
 * the caller's line sink adds one).
 */
export function renderBanner(version: string): string {
  const divider = `${DARK}${RULE}${RESET}`;
  const lines = [
    '',
    `  ${BIRD[0]}   ${BOLD}${WHITE}canary${RESET}  ${GOLD}v${version}${RESET}`,
    `  ${BIRD[1]}   ${MUTED}${TAGLINE}${RESET}`,
    `  ${BIRD[2]}   ${DARK}${NETWORK}${RESET}`,
    `       ${divider}`,
    '',
  ];
  return lines.join('\n');
}
