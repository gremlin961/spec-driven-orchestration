## ADDED Requirements

### Requirement: Expected-SHA CAS lease mutations and PR handoff primitives
`ForgeAdapter` SHALL provide compare-and-swap (CAS) branch push/delete operations pinned to an expected remote head SHA (`pushBranchWithExpectedSha`, `deleteRemoteBranchWithExpectedSha`) and PR handoff operations (`commentOnPullRequest`, `closePullRequest`) so operator-gated lease takeovers cannot clobber a freshly revived actor.

#### Scenario: Expected-SHA CAS push updates a stale lease branch atomically
- **WHEN** `pushBranchWithExpectedSha("sdo/impl/auth-v2", "refs/heads/sdo/impl/auth-v2", "<staleSha>")` runs and the remote ref still points to `<staleSha>`
- **THEN** it executes `git push --force-with-lease=refs/heads/sdo/impl/auth-v2:<staleSha> origin refs/heads/sdo/impl/auth-v2:refs/heads/sdo/impl/auth-v2` and returns `{ ok: true, branch: "sdo/impl/auth-v2", headSha }`

#### Scenario: Expected-SHA CAS push aborts when remote head moved
- **WHEN** `pushBranchWithExpectedSha("sdo/impl/auth-v2", "refs/heads/sdo/impl/auth-v2", "<staleSha>")` runs after the original actor pushed a new commit to the remote ref
- **THEN** the remote rejects the push and the adapter returns `{ ok: false, reason: "cas-mismatch", message }` without overwriting the branch

#### Scenario: Expected-SHA CAS delete removes a stale or orphaned lease branch atomically
- **WHEN** `deleteRemoteBranchWithExpectedSha("sdo/impl/auth-v2", "<staleSha>")` runs
- **THEN** it executes `git push --force-with-lease=refs/heads/sdo/impl/auth-v2:<staleSha> origin :refs/heads/sdo/impl/auth-v2`, returning `{ ok: true, branch: "sdo/impl/auth-v2" }` on success or `{ ok: false, reason: "cas-mismatch", message }` if the remote ref moved

#### Scenario: GitHubForgeAdapter posts handoff comments and closes PRs without force-deleting branches
- **WHEN** `commentOnPullRequest(prId, body)` or `closePullRequest(prId, comment)` is invoked on `GitHubForgeAdapter`
- **THEN** it routes through `gh pr comment` / `gh pr close` (without `--delete-branch`, leaving branch deletion exclusively to CAS `deleteRemoteBranchWithExpectedSha`) and tolerates an already-closed PR cleanly when closing after branch deletion

## MODIFIED Requirements

### Requirement: Explicit offline degradation via GitOnlyAdapter
When GitHub access is unavailable or offline mode is selected, `GitOnlyAdapter` SHALL degrade explicitly rather than fabricating unclaimed or ready forge status.

#### Scenario: GitOnlyAdapter reports offline availability and local origin refs
- **WHEN** `GitOnlyAdapter` is queried for open PRs, checks, or remote lease branches, or called for PR mutations (`createDraftPullRequest`, `updatePullRequestTrailer`, `commentOnPullRequest`, `closePullRequest`)
- **THEN** `adapter.availability` is `"offline"`, `listOpenPullRequests()` returns an empty list with forge-derived status flagged unavailable by consumers, `listRemoteLeaseBranches("sdo/impl/")` inspects local `origin/sdo/impl/*` refs when fetched, and all PR mutation methods fail with an explicit offline error
