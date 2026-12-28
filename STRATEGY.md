---
name: canary
last_updated: '2026-12-28'
version: 3
---

# canary Strategy

## Target problem

AI writes code and tests faster than anyone can check them. Tests pile up where
they're easiest to write, and a green result doesn't say what it proved. A
mocked test, a code reading and a live run all look the same. Teams find out
late, after paying for the CI time.

## Our approach

Canary tests that software does what it's supposed to do, and makes each result
say how it knows.

1. **Intent:** start from the expected behavior, not the code.
2. **Proof:** record what each result ran against: mocked, fake backend or live.
   Unknown stays unknown and never counts as proven.
3. **Real use:** put the cheapest check that can prove the behavior first.

AI can suggest. Repeatable checks decide.

## Who it's for

Engineers building with AI agents who have to stand behind a release. Canary
works alone, and its results can feed any dashboard.

## Key metrics

- Behaviors reported as covered but not proven: zero
- Escaped bugs, by why the tests missed them
- Share of results that say what they ran against
- CI minutes per PR, next to newly proven behaviors
- Share of canary findings people act on

## Tracks

- **Intent:** link tests to expected behaviors.
- **Proof:** label results honestly and catch tests that prove nothing.
- **Real use:** keep CI time and noise down, and show tests that add cost but no
  new proof. A person decides what to do with them.

## Not working on

Generating the most tests, specs and architecture, general code review,
replacing a team's CI, a single health score, or telling people to delete tests.
