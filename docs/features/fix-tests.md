# Fix the ones that break

Canary replaces the patterns it can fix safely and shows you the change first.
Anything that needs a look at the page, like a selector, is left for you or
Claude Code.

```text
$ canary heal-test tests/checkout.spec.ts --dry-run

line 5 (HEAL-002) Replaced page.waitForTimeout() with a TODO comment.
  - await page.waitForTimeout(3000);
  + // TODO(canary): replace with an event-based wait (e.g.
    await expect(locator).toBeVisible())

1 fix(es) ready. Re-run without --dry-run to apply.
```

## Next

- [Replay a failed test](../guides/rewind.md)
- [Turn an incident into a test](../guides/incident-to-regression-test.md)
- [Fixing failing tests](../wiki/Self-Healing-and-Feedback-Loop.md)
