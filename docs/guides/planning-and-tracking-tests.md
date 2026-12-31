# Planning and tracking tests

Writing tests is half the job. The other half is deciding what to test, knowing
what has been run, and telling people what you found.

## From plan to result

```text
Requirement  ->  Test case  ->  Test run  ->  Result  ->  Bug report
what it should   how you'll     one time      pass or     what went
do               check it       you tried it  fail        wrong
```

| Word         | What it means                                                    |
| ------------ | ---------------------------------------------------------------- |
| Test plan    | What you'll test, what you won't, who does it and when           |
| Test case    | One check: the steps, the data and the result you expect         |
| Precondition | What must be true before you start, like "signed in as an admin" |
| Test suite   | A group of tests you run together, like all the checkout tests   |
| Test run     | One time through a test or a suite, with its results             |
| Environment  | Where you ran it: staging or production, which browser or phone  |

Tools use these words differently. In some, a "test run" is one test. In others,
it's the whole suite.

## What to put in a plan

A plan can be a few lines, as long as it answers these questions:

- What changed, and what could it break?
- What matters most if it goes wrong?
- What will a person check, and what will be automated?
- Where will you run it?
- What are you leaving out, and why?

Start with whatever is most likely to break and would hurt most if it did. This
is called **risk-based testing**.

## Write a good test case

- **Check one thing.** If it fails, you know what broke.
- **Say what should be true, not only what to click.** "An expired coupon
  doesn't change the total" still makes sense after the page is redesigned.
- **Keep the setup separate.** Leave out the environment and the account name,
  so the same case works anywhere.

## Decide what to run when

You don't need to run everything every time. Run quick tests often, and slow
ones when they're worth the wait.

| When                  | What to run                                          |
| --------------------- | ---------------------------------------------------- |
| On every pull request | Quick tests, starting with the ones near the change  |
| Every night           | Slow tests, and the ones that use real services      |
| Before a release      | Regression tests, and a person's look at what's new  |
| After a release       | A short smoke test that doesn't change any real data |

You may also hear **critical path**: the few user journeys people can't do
without, like signing in and paying. Run those often.

## Manual or automated

| Better by hand                   | Better automated                      |
| -------------------------------- | ------------------------------------- |
| Looking around a new feature     | Checks you repeat on every change     |
| Judging whether it feels right   | The same steps with lots of data      |
| Something you'll check only once | Anything that must work every release |

## Link tests to requirements

Keep track of which tests check which requirement. Then you can answer two
questions: what hasn't been tested, and what do we rerun when this requirement
changes?

This is called **traceability**. It isn't the same as code coverage, which tells
you which lines ran. You can run every line and still miss a requirement nobody
built.

## Write scenarios everyone can read

Some teams write examples in a format called Gherkin, so product, QA and
developers can agree on them before the code is written.

```gherkin
Scenario: A coupon lowers the total
  Given my cart total is 100 dollars
  When I apply the coupon SAVE10
  Then my total is 90 dollars
```

Working this way is called **behavior-driven development**, or BDD.

## Run one test with many inputs

If the steps stay the same and only the data changes, write the test once and
give it a list.

| Coupon  | Total before | Total after |
| ------- | ------------ | ----------- |
| SAVE10  | 100          | 90          |
| SAVE10  | 0            | 0           |
| EXPIRED | 100          | 100         |

This is called a **data-driven** or **parameterized** test. You choose every
row. In a [property test](test-types.md#property-tests), the computer chooses
the inputs.

## Report a bug

A good report lets someone else see the problem without asking you anything:

- **Title:** what's wrong and where.
- **Steps:** how to make it happen, starting from the beginning.
- **Expected:** what should have happened.
- **Actual:** what happened instead.
- **Environment:** version, browser, device and account type.
- **Evidence:** a screenshot, a recording or the error message. Remove passwords
  and customer details first.

**Severity** is how bad the problem is. **Priority** is how soon to fix it. A
typo in the company name on the home page is low severity and high priority.

## Next

- [Canary for manual testers](../wiki/For-Manual-Testers.md): turn the test
  cases you have into automated tests.
- [Brief a manual tester](mission-briefing.md): turn a code change into a list
  of things to check.
- [Map user journeys to tests](coverage-map.md): see which user journeys have
  tests.
- [Build a release dossier](release-dossier.md): collect the results for a
  release.
