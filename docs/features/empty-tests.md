# Catch tests that prove nothing

A test can pass on every run and still check nothing. Canary reads your test
files and points at the ones no bug could ever fail, along with fixed waits and
selectors that break easily.

```text
$ canary vacuity-check tests

[CRITICAL] tests/cart.spec.ts:5 (VAC-001)
  adds an item to the cart: Assertion compares a value with
  itself; no implementation can fail it.
  → Assert the value the code under test should have
    produced, not the input.
```

## Next

- [One we found in our own tests](../examples/test-that-tested-itself.md)
- [Check a pull request](../guides/check.md)
- [Take a test inventory](../guides/test-inventory.md)
