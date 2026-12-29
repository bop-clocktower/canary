// styles -- the one stylesheet every panel shares (#1151 phase 3).
//
// A constructed sheet, not a <style> element, so a host's strict CSP cannot
// block it. It reads only tokens.css custom properties: no literal colors.

const CSS = `
:host {
  display: block;
  font: 0.95rem/1.45 var(--canary-font);
  color: var(--canary-text);
}
h2 {
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--canary-muted);
  margin: 0 0 var(--canary-space-2);
}
h3 { font-size: 0.95rem; margin: 0 0 var(--canary-space-1); }
.card, [part='body'].card {
  background: var(--canary-surface);
  border: 1px solid var(--canary-border);
  border-radius: var(--canary-radius);
  box-shadow: var(--canary-shadow);
  padding: var(--canary-space-2) 16px;
}
[part='body']:empty { display: none; }
.scroll { overflow-x: auto; }
td [data-state] { color: var(--state); white-space: nowrap; }
details { margin-top: var(--canary-space-2); }
summary { cursor: pointer; color: var(--canary-muted); font-weight: 600; padding: var(--canary-space-1) 0; }
a { color: inherit; text-underline-offset: 2px; }
:focus-visible { outline: 2px solid var(--canary-accent); outline-offset: 2px; }
.rows > .flag { border-left: 4px solid var(--state, var(--canary-border)); padding-left: var(--canary-space-2); }
ul, ol { list-style: none; margin: 0; padding: 0; }
.rows > li { padding: 10px 0; border-top: 1px solid var(--canary-border); }
.rows > li:first-child { border-top: 0; }
.cards {
  display: grid;
  gap: var(--canary-space-2);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
}
.cards > li { border-left: 4px solid var(--state, var(--canary-border)); }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th {
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--canary-muted);
  background: var(--canary-page);
}
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--canary-border); }
th:not(:first-child), td:not(:first-child) { text-align: right; }
tbody tr:last-child > * { border-bottom: 0; }
tbody th { font-size: inherit; letter-spacing: 0; text-transform: none; color: inherit; background: none; }
.facts tr > :not(:first-child) { text-align: left; }
code { overflow-wrap: anywhere; font-family: var(--canary-mono); font-size: 0.85em; color: var(--canary-muted); }
.muted { color: var(--canary-muted); }
.num { font-variant-numeric: tabular-nums; }
.row { display: flex; align-items: center; justify-content: space-between; gap: var(--canary-space-2); }
.summary { margin: 0 0 var(--canary-space-2); font-weight: 600; color: var(--state, var(--canary-muted)); }
.pill {
  display: inline-block;
  padding: 1px 10px;
  border: 1px solid var(--state, var(--canary-border));
  border-radius: 999px;
  background: var(--state-tint, var(--canary-page));
  color: var(--state, var(--canary-muted));
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}
section + section { margin-top: 20px; }
.trend > li {
  display: grid;
  grid-template-columns: 5.6rem minmax(3rem, 1fr) 3.9rem auto;
  align-items: center;
  gap: 10px;
  padding: 3px 0;
}
.trend > li > .muted { text-align: right; }
.trend .against { grid-column: 1 / -1; margin-top: -8px; font-size: 0.8em; }
.trend > li > strong { text-align: right; }
.rows strong { display: block; }
.about { margin: var(--canary-space-1) 0 0; }
.tiles > li { border-left: 4px solid var(--state, var(--canary-border)); }
.tiles strong { display: block; font-size: 2rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
.tiles p { margin: var(--canary-space-1) 0 0; }
.cards .row { overflow-wrap: anywhere; flex-wrap: wrap; align-items: baseline; margin-bottom: var(--canary-space-1); }
.name { font-weight: 700; }
.name .muted { font-weight: 400; }
.stats {
  display: grid;
  gap: var(--canary-space-2);
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
}
.stats > li { background: var(--state-tint, var(--canary-surface)); border-color: var(--state, var(--canary-border)); }
.stats .label {
  display: block;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--canary-muted);
}
.stats strong { display: block; font-size: 2rem; line-height: 1.3; font-variant-numeric: tabular-nums; }
.big { font-size: 2rem; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.strip { display: flex; gap: 3px; margin-top: var(--canary-space-2); }
.strip > span { width: 12px; height: 12px; border-radius: 2px; background: var(--state, var(--canary-track)); }
.bar { display: block; height: 8px; border-radius: 4px; background: var(--canary-track); overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--state, var(--canary-accent)); }
.abstain {
  color: var(--canary-abstain);
  margin: var(--canary-space-2) 0 0;
  padding: 10px 14px;
  background: var(--canary-surface);
  border: 1px solid var(--canary-border);
  border-left: 3px solid var(--canary-accent);
  border-radius: var(--canary-radius);
}
/* Collapsed, never display:none: a hidden live region may not announce. */
.abstain:empty { margin: 0; padding: 0; border: 0; }
p.abstain:not([role]) { margin: var(--canary-space-1) 0 0; padding: 0; border: 0; background: none; font-style: italic; }
[data-state='passing'], [data-state='healthy'], [data-state='passed'], [data-state='reported'] { --state: var(--canary-ok); --state-tint: var(--canary-ok-tint); }
[data-state='failing'], [data-state='critical'], [data-state='failed'] { --state: var(--canary-fail); --state-tint: var(--canary-fail-tint); }
[data-state='cancelled'], [data-state='degraded'], [data-state='incomplete'], [data-state='partly-reported'] { --state: var(--canary-warn); --state-tint: var(--canary-warn-tint); }
[data-state='dark'], [data-state='undated'], [data-state='future'], [data-state='never-reported'], [data-state='not-assessed'], [data-state='not-reported'] { --state: var(--canary-dark); --state-tint: var(--canary-dark-tint); }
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
