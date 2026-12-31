// styles -- the one stylesheet every panel shares (#1151 phase 3).
//
// A constructed sheet, not a <style> element, so a host's strict CSP cannot
// block it. It reads only tokens.css custom properties: no literal colors.

const CSS = `
:host {
  display: block;
  font: 400 1.0625rem/1.55 var(--canary-font);
  color: var(--canary-text);
}
*, *::before, *::after { box-sizing: border-box; }
h2, h3, p, ul { margin: 0; }
ul { padding: 0; list-style: none; }
h2 {
  font: 700 clamp(1.45rem, 2.4vw, 1.9rem)/1.15 var(--canary-display);
  letter-spacing: -0.03em;
  text-wrap: balance;
}
h3 { font-size: 1.0625rem; font-weight: 600; }
strong { font-weight: 600; }
a { color: inherit; text-underline-offset: 0.2em; }
code { font: 0.875rem/1.5 var(--canary-mono); overflow-wrap: anywhere; }
:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
.muted, .about, .note { color: var(--canary-muted); }
.num { font-variant-numeric: tabular-nums; }
.note { max-width: 46em; margin-top: 8px; }
.state { font-weight: 600; color: var(--state, inherit); }
td [data-state] { color: var(--state); }

/* Collapsed, never display:none: a hidden live region may not announce. */
.abstain { max-width: 46em; margin-top: 12px; color: var(--canary-abstain); }
.abstain:empty { margin: 0; }

.rows { margin-top: 20px; border-top: 2px solid var(--canary-text); overflow-wrap: anywhere; }
.rows > li { border-bottom: 1px solid var(--canary-border); }
.rows > .flag, .rows > .pair { display: grid; gap: 4px 32px; padding-block: 14px; }
.rows > .flag { grid-template-columns: 8.5rem minmax(0, 1fr); }
.rows > .pair { grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); }
details > summary { padding-block: 12px; cursor: pointer; font-weight: 600; }
details > .rows { margin-top: 0; }

/* One suite, one row. */
.suite, details > .suite {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) 186px minmax(0, 1fr) minmax(0, 1fr) 84px;
  gap: 6px 24px;
  align-items: center;
  padding-block: 16px;
  font-weight: 400;
  list-style: none;
}
.suite::-webkit-details-marker { display: none; }
.suite > .counts { grid-column: 3; }
.suite .name { font-size: 1.1875rem; }
.suite small { display: block; color: var(--canary-muted); font-size: 0.9375rem; }
.more {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-self: end;
  font-size: 0.9375rem;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.suite:hover .more { text-decoration-thickness: 2px; }
/* Points down when closed and up when open. */
.more::after {
  content: '';
  width: 8px;
  height: 8px;
  border: solid currentColor;
  border-width: 0 2px 2px 0;
  transform: translateY(-2px) rotate(45deg);
}
[open] > .suite .more::after { transform: translateY(2px) rotate(225deg); }
.opened { padding: 4px 0 24px; }
.strip { display: flex; align-items: flex-end; gap: 2px; height: 28px; }
.strip i { flex: 0 0 4px; height: 100%; background: var(--canary-ok); }
.strip.few i { flex-basis: 10px; }
.strip i[data-run='failed'] { height: 55%; background: var(--canary-fail); }
.strip i[data-run='cancelled'], .strip i[data-run='incomplete'] { height: 25%; background: var(--canary-warn); }
/* Old green must not read as current green. */
:is([data-state='dark'], [data-state='undated'], [data-state='future']) .strip i[data-run='passed'] { background: var(--canary-dark); }
.rows + .rows { margin-top: 0; border-top: 0; }
h2 + div > .muted:first-child { margin-top: 8px; }
section > h3 { margin-top: 28px; }
section > .scroll { margin-top: 8px; }
:host(canary-standards) table { table-layout: fixed; }
.broken { margin-bottom: 20px; padding-left: 16px; border-left: 4px solid var(--canary-fail); overflow-wrap: anywhere; }
.broken li + li { margin-top: 12px; }

/* A table too wide for the page scrolls; its words never break to fit. */
.scroll { overflow-x: auto; margin-top: 20px; overflow-wrap: normal; }
.opened :is(th, td) { white-space: nowrap; }
.opened .scroll, details > .scroll { margin-top: 0; }
table { width: 100%; border-collapse: collapse; }
th, td {
  padding: 10px 24px 10px 0;
  border-bottom: 1px solid var(--canary-border);
  text-align: left;
  vertical-align: top;
}
th { font-weight: 600; }
thead th { border-bottom: 2px solid var(--canary-text); }
.opened thead th { border-bottom-width: 1px; }

/* The band answers the question. Rings appear only when something failed. */
:host([data-tone]), .band {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  overflow-wrap: anywhere;
  background: var(--canary-band-unproven);
  color: var(--canary-on-band-unproven);
}
:host([data-tone='pass']), .band[data-tone='pass'] { background: var(--canary-band-pass); color: var(--canary-on-band-pass); }
:host([data-tone='fail']), .band[data-tone='fail'] { background: var(--canary-band-fail); color: var(--canary-on-band-fail); }
:host([data-tone='fail'])::before, .band[data-tone='fail']::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: repeating-radial-gradient(
    circle at 88% 60%,
    transparent 0 51px,
    var(--canary-band-fail-ring) 52px 55px,
    transparent 56px
  );
  -webkit-mask-image: linear-gradient(90deg, transparent 45%, currentColor);
  mask-image: linear-gradient(90deg, transparent 45%, currentColor);
}
:host([data-tone]) {
  padding: 0 max(var(--canary-gutter), (100% - 1200px) / 2 + var(--canary-gutter)) clamp(40px, 6vw, 72px);
}
:host([data-tone]) h2 { margin-top: 8px; font-size: clamp(2.35rem, 5.6vw, 4.4rem); line-height: 1.02; }
:host([data-tone]) .answer { margin-top: 20px; }
:host([data-tone]) :is(.answer p, .abstain) { max-width: 36em; font-size: 1.1875rem; line-height: 1.5; color: inherit; }
:host([data-tone]) .answer p + p { margin-top: 8px; }
:host([data-tone]) .abstain { margin-top: 8px; }

/* The picker: each project's own band, side by side. The page already has a
   heading for them, so theirs is for screen readers. */
:host(canary-sites) h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
:host(canary-sites) .abstain { margin-inline: var(--canary-gutter); }
.bands { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 2px; }
.bands > li { padding: clamp(28px, 4vw, 52px) var(--canary-gutter); }
.bands .project { font-size: 1.1875rem; }
.bands p { max-width: 34em; }
.bands .title {
  margin: 6px 0 14px;
  font: 700 clamp(1.9rem, 3.6vw, 3rem)/1.05 var(--canary-display);
  letter-spacing: -0.03em;
  text-wrap: balance;
}
.bands .title ~ p + p { margin-top: 8px; }
.bands a { display: inline-block; margin-top: 24px; font-weight: 600; }
/* The whole band is the target; the link's words are its name. */
.bands a::after { content: ''; position: absolute; inset: 0; }
.bands a:focus-visible { outline: 0; }
.bands a:focus-visible::after { outline: 3px solid currentColor; outline-offset: -8px; }

@media (max-width: 860px) {
  .suite, details > .suite { grid-template-columns: minmax(0, 1fr) auto; }
  .suite > :is(.who, .strip, .counts, .against) { grid-column: 1; }
  .suite > .more { grid-column: 2; grid-row: 1; }
  :host([data-tone='fail'])::before, .band[data-tone='fail']::before {
    -webkit-mask-image: linear-gradient(90deg, transparent 70%, currentColor);
    mask-image: linear-gradient(90deg, transparent 70%, currentColor);
  }
}
@media (max-width: 620px) {
  .rows > .flag, .rows > .pair { grid-template-columns: minmax(0, 1fr); }
}
[data-state='passing'], [data-state='healthy'], [data-state='reported'] { --state: var(--canary-ok); }
[data-state='failing'], [data-state='critical'] { --state: var(--canary-fail); }
[data-state='cancelled'], [data-state='degraded'], [data-state='incomplete'], [data-state='partly-reported'] { --state: var(--canary-warn); }
[data-state='dark'], [data-state='undated'], [data-state='future'], [data-state='never-reported'], [data-state='not-assessed'], [data-state='not-reported'], [data-state='not-applicable'] { --state: var(--canary-dark); }
`;

/** @type {CSSStyleSheet | null} */
let sheet = null;
export function styles() {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
  }
  return sheet;
}
