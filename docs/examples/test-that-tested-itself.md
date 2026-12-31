# A test that never ran our code

## The app

Canary. We run Canary on our own tests, and this is one of ours.

## The problem

PR Guardian works out which changed code has no test. It passes around a small
record that says which file changed and which lines. This test was meant to
protect that record:

```ts
it('changed unit fields', () => {
  const unit: ChangedUnit = {
    path: 'agent/core/foo.py',
    added_ranges: [[12, 28]],
  };
  expect(unit.path).toBe('agent/core/foo.py');
  expect(unit.added_ranges).toEqual([[12, 28]]);
  expect(unit.symbol).toBeUndefined();
});
```

It builds the record, then checks that the record holds what it just put in. It
never calls PR Guardian, so we could have broken PR Guardian completely and this
would still pass.

## How Canary helped

`canary vacuity-check` reads tests and points at the ones that prove nothing.
This is what it says about that file before the fix:

```text
$ canary vacuity-check ts/test/guardian-coverage.test.ts

[WARNING] ts/test/guardian-coverage.test.ts:67 (VAC-002) [import-inferred]
  changed unit fields: This test references none of the symbols the file imports from first-party modules.
  → If the target is reached indirectly, add `// @covers <symbol>` so the check verifies the real target instead of inferring one.

1 finding(s) across 63 checked [1 file(s) resolved, 63 test(s) scanned]
```

## The outcome

The test now hands the record to PR Guardian and checks what comes back:

```ts
const [result] = resolveFromHeuristic([unit], dir);
expect(result!.unit).toEqual({
  path: 'agent/core/foo.py',
  added_ranges: [[12, 28]],
});
```

Run on the fixed file, the same command finds nothing in 63 tests.

Canary isn't always right. That round looked at 34 findings: 6 were tests we
fixed, 6 went away when we improved the check, and the rest were false alarms
that we wrote down.

[See the pull request](https://github.com/bop-clocktower/canary/pull/1254).
