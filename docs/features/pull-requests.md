# Check every pull request

Stop new test problems at review without cleaning up the old ones first. Canary
fails only on files the pull request changed, and counts the rest.

```text
$ canary check tests --base origin/main

tests/cart.spec.ts:5  adds an item to the cart
  Problem: Assertion compares a value with itself; no
  implementation can fail it.
  Why it matters: It passes whatever the code does, so it
  can never catch a bug.
  What to do: Assert the value the code under test should
  have produced, not the input.
```

## Next

- [Check a pull request](../guides/check.md)
- [Review coverage on every PR](../guides/pr-guardian.md)
- [Run likely failures first](../guides/order.md)
