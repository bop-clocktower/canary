/** The `time-dep` detector: tests that depend on the clock or the timezone. */

import { scriptDetector, type RuleWords } from './script-detector.js';

const WORDS: RuleWords = new Map([
  [
    'BH001-wall-clock',
    {
      problem:
        'This reads the real clock, so the date and time can change the result.',
      why: 'It can fail at midnight, when the clocks change or on a leap day.',
      fix: 'Use a fixed time: freeze the clock, or pass a set date to the code.',
    },
  ],
  [
    'BH002-real-delay',
    {
      problem: 'This waits for a set amount of real time.',
      why: 'It slows every run, and fails when the machine is slower than the wait allows.',
      fix: 'Wait for the result itself, or use a fake timer.',
    },
  ],
  [
    'BH003-local-timezone',
    {
      problem: 'This uses the timezone or language of the machine it runs on.',
      why: 'The same test can pass on a laptop and fail in CI.',
      fix: 'Set the timezone, and the language if there is one, in the call.',
    },
  ],
  [
    'BH004-naive-datetime-compare',
    {
      problem:
        'This works with dates without saying which timezone they are in.',
      why: "The result can change with the machine's timezone and when the clocks change.",
      fix: 'Give the dates a timezone, such as UTC. To move by days, add days and not seconds.',
    },
  ],
]);

export const timeDep = scriptDetector({
  name: 'time-dep',
  skill: 'blackhawk',
  words: WORDS,
});
