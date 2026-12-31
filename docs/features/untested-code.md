# Find what nobody has tested

Start with the files that change often and that everything else depends on. Then
map your user journeys, and see which ones have no test at all.

This is from the map Canary writes, run on our own code:

```text
$ canary critical-areas

ts/src/core/gate-result.ts
  4 commits in 90 days, 43 importers, coverage not measured
ts/src/guardian/cli.ts
  23 commits in 90 days, 4 importers, coverage not measured
```

## Next

- [Rank your riskiest files](../guides/critical-areas.md)
- [Map user journeys to tests](../guides/coverage-map.md)
- [Brief a manual tester](../guides/mission-briefing.md)
