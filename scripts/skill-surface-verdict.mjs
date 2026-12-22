#!/usr/bin/env node
// The verdict over a `canary skills verify --json` report, for dogfood.yml.
//
// Two denominators, checked separately. `skills verify` is advisory and exits
// 0 on findings, so this reads the JSON and decides: a collapsed denominator
// on EITHER half is an error annotation, because a sweep that inspected
// nothing has abstained, not passed (#508). Findings themselves are warnings
// while precision is unknown (ADR 0010).
//
// This was an inline `node -e` in the workflow until #1958. A finding's
// `skill` and `detail` come from SKILL.md text and JSON.parse turns `\n` back
// into a real newline, so a hand-built `::warning` could be made to forge a
// second annotation. It is a script now so every line goes through
// `annotation` and the step is testable.
//
//   node scripts/skill-surface-verdict.mjs [surfaces.json]
//
// Exit 1 when either half verified zero items, else 0.
import { readFileSync } from 'node:fs';

import { annotation } from './lib/workflow-command.mjs';

const r = JSON.parse(readFileSync(process.argv[2] ?? 'surfaces.json', 'utf8'));
let broke = 0;
for (const half of ['surfaces', 'examples']) {
  const { checked, abstained, findings } = r[half];
  console.log(`${half}: checked=${checked} findings=${findings.length}`);
  if (abstained) {
    console.log(
      annotation(
        'error',
        { title: 'Skill surface check abstained' },
        `the ${half} half verified ZERO items, so it measured nothing. This is not a pass.`,
      ),
    );
    broke = 1;
  }
  for (const f of findings) {
    console.log(
      annotation(
        'warning',
        { title: f.kind },
        `${f.skill ?? f.name}: ${f.detail}`,
      ),
    );
  }
}
// #707: the skipped bucket is TWO facts and only one is a gap — blocks nobody
// could run, and blocks the author declared prose with
// `<!-- canary:illustrative -->`. Reporting the sum alone is what let
// 4-executed-of-33 read as coverage for a full cycle.
const skipped = r.examples.skipped.length;
const illustrative = r.examples.illustrative ?? 0;
const total = r.examples.checked + skipped;
console.log(
  annotation(
    'notice',
    { title: 'Example denominator' },
    `executed=${r.examples.checked} illustrative=${illustrative} unverifiable=${skipped - illustrative} total=${total}`,
  ),
);
process.exit(broke);
