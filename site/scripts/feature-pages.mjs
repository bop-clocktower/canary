/** The Features and Examples sections of pages.mjs. */

const feature = (name, title, about, note) => ({
  src: `docs/features/${name}.md`,
  slug: `features/${name}`,
  title,
  about,
  note,
});
const example = (name, title, about, note) => ({
  src: `docs/examples/${name}.md`,
  slug: `examples/${name}`,
  title,
  about,
  note,
});

export const FEATURES = {
  slug: 'features',
  title: 'Features',
  about:
    'What Canary does. Use the parts you need: these commands run on your machine, with no API key.',
  groups: [
    {
      label: 'Write and fix',
      pages: [
        feature(
          'write-tests',
          'Write tests from a sentence',
          'Say what should happen. Canary picks the framework and writes the test.',
        ),
        feature(
          'fix-tests',
          'Fix the ones that break',
          'Replace the patterns that are safe to fix, and see the change first.',
        ),
      ],
    },
    {
      label: 'Find problems',
      pages: [
        feature(
          'empty-tests',
          'Catch tests that prove nothing',
          'Find the tests that pass whatever your code does.',
        ),
        feature(
          'untested-code',
          'Find what nobody has tested',
          'Rank risky files, and see which user journeys have no test.',
        ),
        feature(
          'pull-requests',
          'Check every pull request',
          'Fail on new test problems without cleaning up the old ones first.',
          'canary check needs a version of Canary newer than 12.0.0.',
        ),
      ],
    },
    {
      label: 'Share results',
      pages: [
        feature(
          'reports',
          'Show people what the tests say',
          'Turn your results into a small website anyone can read.',
        ),
      ],
    },
  ],
};

export const EXAMPLES = {
  slug: 'examples',
  title: 'Examples',
  about:
    'Real problems Canary found in our own projects, then prompts and a report to try yourself.',
  groups: [
    {
      label: 'Real problems, fixed',
      pages: [
        example(
          'lost-edits',
          'An edit that vanished',
          'A LEGO collection app lost the second of two quick edits, and 255 tests passed.',
        ),
        example(
          'new-year',
          'A bug that only shows up at New Year',
          'The same app accepted a set on one machine and skipped it on another.',
          'canary check needs a version of Canary newer than 12.0.0.',
        ),
        example(
          'test-that-tested-itself',
          'A test that never ran our code',
          "One of Canary's own tests only checked its own sample data.",
        ),
      ],
    },
    {
      label: 'Try it yourself',
      pages: [
        {
          src: 'examples/README.md',
          slug: 'examples/prompts',
          title: 'Prompts to try',
          about: 'Paste one into Claude Code and Canary writes the test.',
          custom: true,
        },
        {
          slug: 'reports/demo',
          title: 'Demo test report',
          about: 'Click through a report for a made-up shop.',
          custom: true,
        },
      ],
    },
  ],
};
