/**
 * The repo docs the site publishes, in reading order. The sidebar, the section
 * front pages and the page descriptions all come from here.
 *
 * Leaves out pages written for people working on Canary itself. A link to one
 * of those goes to GitHub.
 */

import { EXAMPLES, FEATURES } from './feature-pages.mjs';

const wiki = (name, title, about) => ({
  src: `docs/wiki/${name}.md`,
  slug: `docs/${name.toLowerCase()}`,
  title,
  about,
});
/**
 * Guides follow main, and people install the last release. `note` says which
 * parts that release does not have yet. Drop it once they ship.
 */
const guide = (name, title, about, note) => ({
  src: `docs/guides/${name}.md`,
  slug: `guides/${name}`,
  title,
  about,
  note,
});

/**
 * `custom` marks a page that is not made from a Markdown file. It is listed
 * with the others, and a link to its `src`, if it has one, goes to it.
 */
export const SECTIONS = [
  FEATURES,
  EXAMPLES,
  {
    slug: 'docs',
    title: 'Docs',
    about: 'Install Canary, write your first test, and see how it works.',
    groups: [
      {
        label: 'Start here',
        pages: [
          wiki(
            'Getting-Started',
            'Getting started',
            'Install Canary and generate your first test.',
          ),
          wiki(
            'For-Manual-Testers',
            'Canary for manual testers',
            'Turn the test cases you already write into automated tests.',
          ),
          wiki(
            'Writing-Good-Prompts',
            'Writing good prompts',
            'What to put in a prompt so the test covers what you meant.',
          ),
          wiki(
            'Troubleshooting',
            'Troubleshooting',
            'Fixes for the problems people hit most.',
          ),
        ],
      },
      {
        label: 'How it works',
        pages: [
          wiki(
            'Architecture-Deep-Dive',
            'Architecture',
            'What runs without a model, what a skill does, and where each part lives.',
          ),
          wiki(
            'Self-Healing-and-Feedback-Loop',
            'Fixing failing tests',
            'How Canary diagnoses a failing or flaky test and proposes a fix.',
          ),
          wiki(
            'Ingest-Reporter',
            'Ingest reporter',
            'Send Playwright results to your own QA dashboard.',
          ),
        ],
      },
    ],
  },
  {
    slug: 'guides',
    title: 'Guides',
    about: 'Testing basics, then one guide per job with the commands to run.',
    groups: [
      {
        label: 'Testing basics',
        pages: [
          guide(
            'test-levels',
            'Test levels',
            'Unit, integration, API and end to end, how to pick one, and what a failure tells you.',
          ),
          guide(
            'test-types',
            'Test types',
            'Smoke, regression, load, property and the rest, in plain words.',
          ),
          guide(
            'choosing-test-cases',
            'Choosing what to test',
            'How to pick the inputs most likely to find a bug, and what each approach is called.',
          ),
          guide(
            'planning-and-tracking-tests',
            'Planning and tracking tests',
            'Test plans, good test cases, what to run when, and bug reports.',
          ),
        ],
      },
      {
        label: 'Check your tests',
        pages: [
          guide(
            'check',
            'Check a pull request',
            'Fail a pull request that adds a test problem, with canary check.',
            'canary check needs a version of Canary newer than 12.0.0.',
          ),
          guide(
            'verify',
            'Prove the journeys that matter',
            'Run the tests of the critical user journeys a pull request touches, with canary verify.',
            'canary verify needs a version of Canary newer than 12.0.0.',
          ),
          guide(
            'pr-guardian',
            'Review coverage on every PR',
            'Set up PR Guardian to report changed code that no test covers.',
            'Scoring the body of an arrow function without braces on its own needs a version of Canary newer than 12.0.0.',
          ),
        ],
      },
      {
        label: 'Decide what to test',
        pages: [
          guide(
            'critical-areas',
            'Rank your riskiest files',
            'Rank files by churn, importers and coverage with canary critical-areas.',
          ),
          guide(
            'coverage-map',
            'Map user journeys to tests',
            'See which user journeys are tested, and how deeply, with canary coverage-map.',
          ),
          guide(
            'mission-briefing',
            'Brief a manual tester',
            'Turn a diff into a test charter for a person with canary briefing.',
          ),
          guide(
            'test-inventory',
            'Take a test inventory',
            'Write the inventory that canary ci-ready scores your suite from.',
            'Path aliases and the warning about an old critical-areas list need a version of Canary newer than 12.0.0.',
          ),
          guide(
            'order',
            'Run likely failures first',
            'Order test files by run history and the diff with canary order.',
          ),
        ],
      },
      {
        label: 'Write better tests',
        pages: [
          guide(
            'property-test-generation',
            'Generate property tests',
            'Get likely invariants and a seeded property test from a function.',
          ),
          guide(
            'incident-to-regression-test',
            'Turn an incident into a test',
            'Go from a stack trace to a regression test that fails for the right reason.',
          ),
        ],
      },
      {
        label: 'Learn from past runs',
        pages: [
          guide(
            'rewind',
            'Replay a failed test',
            'Rerun a failure at the commit it failed on with canary rewind.',
          ),
          guide(
            'history-gaps',
            'Find gaps in run history',
            'See which reports your saved run history can and cannot feed.',
          ),
          guide(
            'audit',
            'See where CI time goes',
            'Find slow and repeated tests in downloaded results with canary audit.',
            'canary audit needs a version of Canary newer than 12.0.0.',
          ),
        ],
      },
      {
        label: 'Report',
        pages: [
          guide(
            'release-dossier',
            'Build a release dossier',
            'Collect the test evidence for a release and see what is missing.',
          ),
          guide(
            'audit-evidence-export',
            'Export audit evidence',
            'Write one evidence pack for a time window, mapped to your controls.',
          ),
          guide(
            'adoption-signals',
            'See if findings get fixed',
            'A local report of what happens to PR Guardian findings.',
          ),
        ],
      },
      {
        label: 'Set up',
        pages: [
          guide(
            'doctor',
            'Check your setup',
            'Find what is wrong with a Canary install, and the fix, with canary doctor.',
          ),
          guide(
            'company-knowledge',
            'Add your own context',
            'Point Canary at your docs, trackers and MCP servers.',
          ),
          guide(
            'tracked-overlays',
            'Share private skills',
            'Install your own skills from a git repo and keep them up to date.',
            'Exit code 2 for a deploy manifest that cannot be used needs a version of Canary newer than 12.0.0.',
          ),
        ],
      },
    ],
  },
];

const LISTED = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.pages));
export const PAGES = LISTED.filter(({ custom }) => !custom);

/** Repo file to address on the site. */
export const URLS = new Map(
  LISTED.filter(({ src }) => src).map(({ src, slug }) => [src, `/${slug}/`]),
);
