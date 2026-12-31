/** The `isolation` detector: tests that depend on each other or on their order. */

import { scriptDetector, type RuleWords } from './script-detector.js';

const WORDS: RuleWords = new Map([
  [
    'SV001-module-mutable-global',
    {
      problem:
        'This is shared by every test in the file, and the file changes it.',
      why: 'What one test leaves in it can make a later test pass or fail.',
      fix: 'Create it inside each test, or in a setup that runs before every test.',
    },
  ],
  [
    'SV002-missing-teardown',
    {
      problem:
        'This setup runs once for all the tests, and nothing cleans up after it.',
      why: 'What it leaves behind can change the result of tests that run later.',
      fix: 'Add the matching teardown, such as `afterAll` or `tearDownClass`.',
    },
  ],
  [
    'SV003-shared-singleton-mutation',
    {
      problem:
        'This changes a setting the whole test process shares, and never puts it back.',
      why: 'Every test that runs later sees the changed value.',
      fix: 'Save the old value and restore it in a teardown.',
    },
  ],
  [
    'SV004-order-coupled-name',
    {
      problem: 'The name or comment says this has to run in a set order.',
      why: 'It can fail when tests run alone, in parallel or in another order.',
      fix: 'Have the test set up what it needs itself, then drop the order from the text.',
    },
  ],
]);

export const isolation = scriptDetector({
  name: 'isolation',
  skill: 'savant',
  words: WORDS,
});
