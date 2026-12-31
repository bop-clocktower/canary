# Write tests from a sentence

Describe what should happen, and Canary picks a framework and writes the test:
Playwright for the browser, Vitest or Pytest for units and APIs, k6 for load.

The recommendation runs on your machine without a model:

```text
$ canary recommend 'load test our checkout API at 50 requests a second'

✅ Canary Recommendation

Test Type: performance
Framework: k6
```

Writing the test happens in Claude Code, with the Canary plugin.

## Next

- [Prompts to try](../../examples/README.md)
- [Writing good prompts](../wiki/Writing-Good-Prompts.md)
- [Generate property tests](../guides/property-test-generation.md)
