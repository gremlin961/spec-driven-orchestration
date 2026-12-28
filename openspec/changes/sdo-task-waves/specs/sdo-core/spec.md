## ADDED Requirements

### Requirement: Shared glob matching and intra-PR task-wave library exports
The `@sdo/core` library SHALL export pure glob matching utilities (`globsPotentiallyOverlap`, `globMatchesPath`) and intra-PR task-wave primitives (`parseTasksMarkdown`, `resolveTaskWaves`, `checkTaskScope`) from its package barrel while `@sdo/conflicts` re-exports `globsPotentiallyOverlap` for backward compatibility.

#### Scenario: `globMatchesPath` matches concrete repo-relative paths against glob patterns
- **WHEN** `globMatchesPath` tests concrete POSIX paths against patterns using `*`, `?`, and `**` (including normalized leading `./` and Windows backslashes)
- **THEN** it returns `true` if and only if the concrete path matches the glob pattern without executing filesystem I/O

#### Scenario: `@sdo/conflicts` preserves `globsPotentiallyOverlap` export without duplicating implementation
- **WHEN** consumers import `globsPotentiallyOverlap` from either `@gremlin961/sdo-core` or `@gremlin961/sdo-conflicts`
- **THEN** both resolve to the same pure glob-overlap implementation with identical behavior across all glob test cases
