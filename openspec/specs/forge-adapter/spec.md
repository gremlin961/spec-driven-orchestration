# forge-adapter Specification

## Purpose
Defines the pluggable `ForgeAdapter` interface, the `gh`-backed `GitHubForgeAdapter` implementation for multi-human PR scanning and atomic branch leasing, and the `GitOnlyAdapter` offline fallback.

## Requirements

### Requirement: Pluggable ForgeAdapter contract and open-PR scanning
All forge and GitHub operations SHALL be routed through the `ForgeAdapter` interface, supporting open Spec and Impl PR metadata retrieval (including drafts), path-scoped changed-file inspection, ref-based file reads, remote lease branch listing, and explicit atomic lease mutations.

#### Scenario: GitHubForgeAdapter fetches open PRs in a single GraphQL query
- **WHEN** `GitHubForgeAdapter.listOpenPullRequests()` is invoked
- **THEN** it executes a single `gh api graphql` request returning open Draft and Ready PRs with `number`, `url`, `title`, `headBranch`, `baseBranch`, `isDraft`, `author`, `labels`, `headSha`, `lastCommitAt`, `body`, and normalized `checksState`

#### Scenario: Targeted file inspection scopes to requested path prefix
- **WHEN** `getPullRequestChangedFiles(prId, "openspec/")` is called on a PR touching both application code and `openspec/changes/<name>/`
- **THEN** the adapter returns only POSIX-normalized changed file paths starting with `"openspec/"`

#### Scenario: Ref file read returns null for absent files
- **WHEN** `readFileAtRef(ref, filePath)` queries a file path that does not exist at the given Git ref or commit SHA
- **THEN** the adapter returns `null` rather than throwing an unhandled error

### Requirement: Atomic branch lease push via server-side CAS
`ForgeAdapter.pushLeaseBranchAtomically` SHALL enforce change-level mutual exclusion using Git's `--force-with-lease` non-existence assertion against `refs/heads/sdo/impl/<change-id>`.

#### Scenario: First claimer acquires lease atomically
- **WHEN** `pushLeaseBranchAtomically("sdo/impl/auth-v2", "HEAD")` runs and no remote ref `refs/heads/sdo/impl/auth-v2` exists
- **THEN** it executes `git push --force-with-lease=refs/heads/sdo/impl/auth-v2: origin HEAD:refs/heads/sdo/impl/auth-v2` and returns `{ ok: true, branch: "sdo/impl/auth-v2", headSha }`

#### Scenario: Concurrent racer is atomically rejected without overwriting
- **WHEN** two actors race to claim the same change and the remote ref already exists
- **THEN** the second push is rejected by the remote and `pushLeaseBranchAtomically` returns `{ ok: false, reason: "already-claimed", message }` without force-overwriting the remote branch

### Requirement: Explicit offline degradation via GitOnlyAdapter
When GitHub access is unavailable or offline mode is selected, `GitOnlyAdapter` SHALL degrade explicitly rather than fabricating unclaimed or ready forge status.

#### Scenario: GitOnlyAdapter reports offline availability and local origin refs
- **WHEN** `GitOnlyAdapter` is queried for open PRs, checks, or remote lease branches
- **THEN** `adapter.availability` is `"offline"`, `listOpenPullRequests()` returns an empty list with forge-derived status flagged unavailable by consumers, `listRemoteLeaseBranches("sdo/impl/")` inspects local `origin/sdo/impl/*` refs when fetched, and `createDraftPullRequest` fails with an explicit offline error
