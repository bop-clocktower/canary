/**
 * The P1 report as Markdown for people. It prints every denominator first
 * (counted in denominator.ts, which also builds the preview JSON); there is
 * no "N of M" headline until cells are graded from runs (P2).
 */
import type { RunCounts } from './build.js';
import {
  denominator,
  ignoredOf,
  ignoredUnclassifiedOf,
  live,
  NO_RUNS,
  unclassifiedOf,
  unmappedOf,
  unmatchedIgnoresOf,
  unmatchedPathsOf,
} from './denominator.js';
import type { Cell } from './grade.js';
import type { CoverageMap, DeployableRow, JourneyRow } from './map.js';
import { DEPTHS, type UnplacedReason } from './types.js';

export function renderMarkdown(
  m: CoverageMap,
  runs: RunCounts = NO_RUNS,
): string {
  return [
    header(m, runs),
    journeysSection(m),
    excludedSection(m),
    deployablesSection(m),
    endpointsSection(m),
    unplacedSection(m),
    ignoredTestsSection(m),
    unmatchedSection(m),
    suggestionsSection(m),
  ]
    .filter((s) => s !== '')
    .join('\n\n');
}

function header(m: CoverageMap, runs: RunCounts): string {
  const d = denominator(m, runs);
  const failed =
    d.finderFailures > 0 ? `; ${d.finderFailures} finder failure(s)` : '';
  const lines = [
    '# Coverage map (static level: files)',
    '',
    `- Files listed: ${d.filesListed} (${skippedText(m, d.skippedTracked)})`,
    `- Journeys: ${d.journeys} (${d.undeclaredJourneys} undeclared; ${d.excludedJourneys} excluded, not counted)`,
    `- Deployables: ${d.deployables} (${d.mapped} mapped; ${d.unmapped} unmapped; ${d.exempt} exempt (package); ${d.ignoredDeployables} ignored); folded into an enclosing deployable: ${d.folded}`,
    `- Unclassified directories: ${d.unclassified + d.ignoredUnclassified} (${d.unclassified} not ignored; ${d.ignoredUnclassified} ignored)`,
    `- Endpoints: ${d.endpoints} (reachability not graded at this level${failed})`,
    `- Test files: ${d.testFiles}; unplaced: ${d.unplaced}; in ignored directories: ${d.ignoredTests}`,
    `- Manifest globs: ${d.manifestGlobs} (${d.unmatchedGlobs} matched nothing)`,
    `- Runs read: ${d.runsRead}; results read: ${d.resultsRead}`,
  ];
  if (!m.gitignore) {
    lines.push(
      '',
      'Note: not a git checkout, so .gitignore was not applied (dependency, build and vendor directories were still skipped).',
    );
  }
  return lines.join('\n');
}

function skippedText(m: CoverageMap, total: number): string {
  const what = `${total} tracked files skipped in dependency directories`;
  if (total === 0) return what;
  return `${what}: ${m.skippedTracked.map((s) => `${s.dir} ${s.files}`).join(', ')}`;
}

function cellText(c: Cell): string {
  if (c.state === undefined) return `files (${c.tests})`;
  // An ungraded cell with placed tests keeps its count visible.
  if (c.state === 'unknown' && c.tests > 0)
    return `${c.state}, files (${c.tests})`;
  return c.source === undefined ? c.state : `${c.state} (${c.source})`;
}

function journeyLabel(j: JourneyRow): string {
  const notes = [
    j.undeclared ? 'undeclared' : '',
    j.ui ? '' : 'no UI',
    j.template ?? '',
  ].filter((s) => s !== '');
  return notes.length > 0 ? `${j.id} (${notes.join(', ')})` : j.id;
}

function journeysSection(m: CoverageMap): string {
  const rows = live(m);
  if (rows.length === 0) {
    return '## Journeys\n\nNo journey is declared or named by a test. Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).';
  }
  const lines = [
    '## Journeys',
    '',
    `| Journey | ${DEPTHS.join(' | ')} |`,
    `| --- |${' --- |'.repeat(DEPTHS.length)}`,
    ...rows.map(
      (j) =>
        `| ${journeyLabel(j)} | ${DEPTHS.map((d) => cellText(j.cells[d])).join(' | ')} |`,
    ),
  ];
  if (m.overlaps.length > 0) {
    const list = m.overlaps
      .map((o) => `${o.file} (${o.journeys.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Overlapping paths (${m.overlaps.length}): ${list}. The paths of more than one journey match these files, so each counts for every one of them.`,
    );
  }
  if (m.unrecognisedLevels.length > 0) {
    const list = m.unrecognisedLevels
      .map((u) => `${u.file} (${u.levels.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Unrecognised levels (${m.unrecognisedLevels.length}): ${list}. These files are placed at their recognised levels only; no alias maps the levels shown.`,
    );
  }
  return lines.join('\n');
}

function excludedSection(m: CoverageMap): string {
  const rows = m.journeys.flatMap((j) =>
    j.excluded === null
      ? []
      : [
          `- ${j.id} (${j.template ?? 'manifest'}): ${j.excluded.reason}; ${j.excluded.issue}`,
        ],
  );
  return rows.length === 0
    ? ''
    : ['## Excluded journeys (not counted)', '', ...rows].join('\n');
}

function mappedText(d: DeployableRow): string {
  if (d.ignored !== null) return 'ignored';
  if (d.exempt) return 'exempt (package)';
  return d.mapped ? 'yes' : '**unmapped**';
}

function deployablesSection(m: CoverageMap): string {
  const lines = [
    '## Deployables',
    '',
    '| Deployable | Kind | Mapped |',
    '| --- | --- | --- |',
    ...m.deployables.map((d) => `| ${d.id} | ${d.kind} | ${mappedText(d)} |`),
  ];
  const un = unmappedOf(m);
  if (un.length > 0) {
    lines.push(
      '',
      `Unmapped deployables (${un.length}): ${un.map((d) => d.id).join(', ')}. No journey lists them and no test inside them is attributed to a journey.`,
    );
  }
  const ignored = [
    ...ignoredOf(m).map(
      (d) => `${d.id} (${d.ignored?.path}: ${d.ignored?.reason})`,
    ),
    ...ignoredUnclassifiedOf(m).map(
      (u) => `${u.id} (unclassified; ${u.ignored?.path}: ${u.ignored?.reason})`,
    ),
  ];
  if (ignored.length > 0) {
    lines.push(
      '',
      `Ignored (${ignored.length}): ${ignored.join('; ')}. Listed by the manifest \`ignore\`; not counted as unmapped or unclassified.`,
    );
  }
  if (m.folded.length > 0) {
    const list = m.folded.map((f) => `${f.id} (into ${f.into})`).join('; ');
    lines.push(
      '',
      `Folded into an enclosing deployable (${m.folded.length}): ${list}. A package.json with no bin, main or exports inside another deployable is part of it, so its files count there.`,
    );
  }
  const unclassified = unclassifiedOf(m);
  if (unclassified.length > 0) {
    const list = unclassified
      .map((u) => `${u.id} (${u.markers.join(', ')})`)
      .join('; ');
    lines.push(
      '',
      `Unclassified (${unclassified.length}): ${list}. A marker was found that no kind rule recognises.`,
    );
  }
  return lines.join('\n');
}

function endpointsSection(m: CoverageMap): string {
  if (m.endpoints.length === 0 && m.finderFailures.length === 0) return '';
  const lines = [
    '## Endpoints',
    '',
    ...m.endpoints.map(
      (e) => `- ${e.deployable}: ${e.method} ${e.path} (${e.source})`,
    ),
  ];
  if (m.finderFailures.length > 0) {
    lines.push(
      '',
      'Finders that failed (their endpoints are unknown, not absent):',
      ...m.finderFailures.map(
        (f) => `- ${f.deployable}: ${f.finder}: ${f.error}`,
      ),
    );
  }
  return lines.join('\n');
}

const REASONS: Readonly<Record<UnplacedReason, string>> = {
  'no-journey': 'no journey',
  'no-depth': 'no depth',
  'ambiguous-deployable': 'more than one journey lists its deployable',
  'not-in-tree': 'result names a file not in the tree',
  'unknown-level': 'suite level not recognised',
};

function unplacedSection(m: CoverageMap): string {
  if (m.unplaced.length === 0) return '';
  return [
    `## Unplaced (${m.unplaced.length})`,
    '',
    ...m.unplaced.map(
      (u) =>
        `- ${u.file}${u.title === undefined ? '' : ` ("${u.title}")`}: ${REASONS[u.reason]}${u.level === undefined ? '' : ` ("${u.level}")`}`,
    ),
  ].join('\n');
}

function ignoredTestsSection(m: CoverageMap): string {
  if (m.ignoredTests.length === 0) return '';
  return [
    `## Test files in ignored directories (${m.ignoredTests.length})`,
    '',
    ...m.ignoredTests.map(
      (t) => `- ${t.file} (${t.ignored.path}: ${t.ignored.reason})`,
    ),
  ].join('\n');
}

function unmatchedSection(m: CoverageMap): string {
  const rows = [
    ...unmatchedPathsOf(m).map(
      (p) => `- journey ${p.journey} paths "${p.path}": matched 0 files`,
    ),
    ...unmatchedIgnoresOf(m).map(
      (r) =>
        `- ignore "${r.path}" (${r.reason}): matched 0 deployable or unclassified directories`,
    ),
  ];
  if (rows.length === 0) return '';
  return [`## Globs that matched nothing (${rows.length})`, '', ...rows].join(
    '\n',
  );
}

function suggestionsSection(m: CoverageMap): string {
  if (m.suggestions.length === 0) return '';
  return [
    '## Suggested templates (not applied)',
    '',
    ...m.suggestions.map(
      (s) =>
        `- ${s.deployable} (${s.kind}) matches ${s.template}. To require its journeys, add "${s.template}" to "extends" in .canary/coverage.json.`,
    ),
  ].join('\n');
}
