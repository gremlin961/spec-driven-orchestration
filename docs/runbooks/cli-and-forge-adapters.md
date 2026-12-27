# Runbook: `@sdo/core`, `sdo` CLI & Forge Adapters

## Design Rules
- **Stateless execution:** Every `sdo` command computes its result fresh from Git + `ForgeAdapter` — no daemon, no local database, no cache files committed to Git.
- **Machine-readable output:** Every CLI command must support `--json` with stable exit codes so skills, orchestrators, and GitHub Actions can consume it deterministically.

## GitHub Forge Adapter (`gh`-backed)
- Prefer a single `gh api graphql` query to fetch open PRs (`headRefName`, `isDraft`, `author`, `labels`, `body`, head commit `committedDate`, `statusCheckRollup`).
- Only fetch file contents for open PRs whose changed files intersect `openspec/` to keep latency low with 10–20+ open PRs.
- **Atomic lease push:** Always push new `sdo/impl/<change-id>` branches with:
  ```bash
  git push --force-with-lease=refs/heads/sdo/impl/<change-id>: origin HEAD:refs/heads/sdo/impl/<change-id>
  ```
  An empty expected OID guarantees atomic server-side rejection if another actor raced to claim the same change.
- **Offline degradation:** When `gh` is unauthenticated or offline, fall back to `GitOnlyAdapter` and mark forge-derived fields explicitly as unavailable.

*(Expand with concrete GraphQL queries, rate-limit handling, and test fixtures during `github-forge-adapter` implementation.)*
