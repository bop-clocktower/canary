# Test types

A test's type is the question it answers. That's separate from its
[level](test-levels.md), which is how much of the app it runs. A regression
test, for example, can be a unit test or an end-to-end test.

## Does it work?

| Type        | The question it answers                                         |
| ----------- | --------------------------------------------------------------- |
| Functional  | Does this feature do what it should?                            |
| Smoke       | Do the basics work well enough to keep testing?                 |
| Sanity      | Does the one thing we just changed look right?                  |
| Regression  | Does everything that used to work still work?                   |
| Exploratory | What happens when a person looks around without a fixed script? |

Some teams use "smoke" and "sanity" for the same thing.

## Does it work well?

| Type          | The question it answers                                           |
| ------------- | ----------------------------------------------------------------- |
| Load          | Is it still fast enough with the number of users we expect?       |
| Stress        | Where does it break, and does it recover?                         |
| Accessibility | Can people use it with a keyboard, a screen reader or large text? |
| Security      | Can someone see or do something they shouldn't?                   |
| Compatibility | Does it work in the browsers and on the devices people have?      |
| Usability     | Can people work out how to use it?                                |

## Ways to write the check

These names describe how a test decides that something is wrong.

| Type          | How it checks                                                    |
| ------------- | ---------------------------------------------------------------- |
| Example-based | You pick an input and write down the answer you expect           |
| Property      | You write a rule that is always true, and it tries many inputs   |
| Snapshot      | It compares the output with a saved copy                         |
| Visual        | It compares a screenshot with a saved one                        |
| Contract      | It checks that two services agree on what they send each other   |
| Mutation      | It breaks your code on purpose, to see whether your tests notice |

### Property tests

Most tests are example-based: a 100 dollar order with `SAVE10` costs 90. A
property test checks a rule instead: for any price, the discounted total is
never below zero and never more than the original. The computer makes up the
prices and tries to break the rule, so it can find cases you wouldn't think to
write.

Canary can suggest rules for a function and write the test once you confirm one.
See [Generate property tests](property-test-generation.md).

## Next

- [Test levels](test-levels.md): how much of the app a test runs.
- [Choosing what to test](choosing-test-cases.md): how to pick the inputs.
