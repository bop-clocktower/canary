# Test levels

A test's level is how much of your app it runs at once. Small tests are fast and
point straight at the problem. Big tests are slower, but they show that the
parts work together.

| Level       | What it runs                          | Example                                          |
| ----------- | ------------------------------------- | ------------------------------------------------ |
| Unit        | One function or class                 | `applyDiscount(100, 'SAVE10')` returns 90        |
| Component   | One piece of the screen, on its own   | The quantity picker won't go below 1             |
| Integration | A few parts together                  | Saving an order writes it to the database        |
| API         | One service, through its requests     | `POST /orders` with an empty cart returns 400    |
| End to end  | The whole app, the way a user sees it | A shopper adds a mug, pays and sees confirmation |

Teams draw these lines in different places. One team's integration test is
another team's component test. What matters is that your team agrees.

## Which level to pick

Pick the smallest level that could catch the bug you're worried about.

| You're worried that                         | Start with  |
| ------------------------------------------- | ----------- |
| A calculation is wrong                      | Unit        |
| A form shows the wrong message              | Component   |
| Two parts disagree about the data           | Integration |
| A service accepts something it shouldn't    | API         |
| A user can't finish something they came for | End to end  |

## What's real and what's fake

Tests often swap a real service for a stand-in, called a **mock** or a **fake**.
That keeps them quick and steady, but a stand-in only knows what you told it.

| The payment service is | You find out                      | You can miss                            |
| ---------------------- | --------------------------------- | --------------------------------------- |
| Faked                  | Whether your own app works        | The real service changed last week      |
| Real                   | Whether you work with it as it is | Little, but it's slower and can be down |

A **contract test** covers the gap. It checks that the real service still
answers the way your stand-in does.

You may also hear **system test** for running the whole app. Some teams fake the
outside services at that level, and save "end to end" for when everything is
real.

## How many of each

A common starting point is the test pyramid: many unit tests, fewer integration
and API tests, and a small number of end-to-end tests for the user journeys that
matter most.

```text
        /  End to end  \        few, slow, realistic
      /  Integration, API  \
    /     Unit, component     \   many, fast, precise
```

It's a guide, not a rule. An app that is mostly screens and services talking to
each other may need more tests in the middle.

## What a failure tells you

When tests fail at several levels, start with the smallest one. It has the
fewest places for the bug to hide.

| What fails                       | Look here first                                      |
| -------------------------------- | ---------------------------------------------------- |
| A unit test                      | That function                                        |
| Integration, but unit tests pass | How the parts connect                                |
| Only a contract test             | The other service changed, so your stand-in is old   |
| Only an end-to-end test          | Sign-in, test data, the environment, or slow loading |

## Acceptance testing

You may also hear "acceptance testing" called a level. It asks whether the
finished work does what was agreed, and the person who asked for it often
decides. It can be done by hand or with automated tests at any level above.

## Next

- [Test types](test-types.md): what a test is trying to find out.
- [Choosing what to test](choosing-test-cases.md): how to pick the inputs.
- [Map user journeys to tests](coverage-map.md): see which user journeys have
  tests.
