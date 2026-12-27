# Runbook: `@sdo/core`, `@sdo/forge`, `sdo` CLI & Forge Adapters

## Design Rules
- **Stateless execution:** Every `sdo` command computes its result fresh from Git + `ForgeAdapter` — no daemon, no local database, no cache files committed to Git.
- **Machine-readable output:** Every CLI command must support `--json` with stable exit codes so skills, orchestrators, and GitHub Actions can consume it deterministically.
- **Adapter isolation:** All forge/GitHub I/O goes through `ForgeAdapter` (`@sdo/forge`), with an injectable `CommandRunner` so unit tests run hermetically without network calls.
- **Offline safety:** `derivePortfolioState` requires `forgeAvailable: true` before emitting `ready_to_claim`. When offline, changes with satisfied deps stay `spec_merged_blocked` with `"forge-offline"` in `blockedReasons`.

## GitHub Forge Adapter (`gh`-backed)
- Prefer a single `gh api graphql` query to fetch open PRs (`headRefName`, `isDraft`, `author`, `labels`, `body`, head commit `committedDate`, `statusCheckRollup`).
- Only fetch file contents for open PRs whose changed files intersect `openspec/` to keep latency low with 10–20+ open PRs.
- **Atomic lease push:** Always push new `sdo/impl/<change-id>` branches with:
  ```bash
  git push --force-with-lease=refs/heads/sdo/impl/<change-id>: origin HEAD:refs/heads/sdo/impl/<change-id>
  ```
  An empty expected OID guarantees atomic server-side rejection if another actor raced to claim the same change.
- **Offline degradation:** When `gh` is unauthenticated or offline, fall back to `GitOnlyAdapter` and mark forge-derived fields explicitly as unavailable.

### Verified GraphQL queries & `gh` lessons `github-forge-adapter` implementation
- **Paginated open-PR scan (`GitHubForgeAdapter.listOpenPullRequests`):**
  ```graphql
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(first: 100, states: OPEN, after: $cursor, orderBy: {field: CREATED_AT, direction: ASC}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number url title headRefName baseRefName isDraft
          author { login }
          labels(first: 100) { nodes { name } }
          headRefOid body
          commits(last: 1) { nodes { commit { committedDate } } }
          statusCheckRollup {
            contexts(first: 100) {
              nodes {
                __typename
                ... on CheckRun { status conclusion }
                ... on StatusContext { state }
              }
            }
          }
        }
      }
    }
  }
  ```
  Invoke with `gh api graphql -f query=... -F owner=... -F name=... [-F cursor=...]` via `execFile` (never shell interpolation). Loop on `pageInfo { hasNextPage endCursor }` and guard against a repeated cursor. Repo `owner/name` is auto-detected with `gh repo view --json nameWithOwner --jq .nameWithOwner` when `options.repo` is omitted.
- **`statusCheckRollup` normalization:** `contexts.nodes` is a union of `CheckRun` and `StatusContext`. Normalize both:
  - `CheckRun`: `conclusion` in `SUCCESS`/`NEUTRAL`/`SKIPPED` → passing; `FAILURE`/`CANCELLED`/`TIMED_OUT`/`ACTION_REQUIRED`/`STARTUP_FAILURE`/`STALE` → failing; otherwise non-completed `status` (`IN_PROGRESS`/`QUEUED`/`PENDING`/`WAITING`/`REQUESTED`) → pending.
  - `StatusContext`: `state` `SUCCESS` → passing; `PENDING`/`EXPECTED` → pending; `FAILURE`/`ERROR` → failing.
  - Precedence: any failing → `failing`, else any pending → `pending`, else all passing → `passing`, empty → `none`, anything unrecognized → `unknown`.
- **Targeted changed files:** `gh api repos/<owner>/<repo>/pulls/<number>/files --paginate --jq '.[].filename'` returns one path per line. Normalize backslashes to `/` and strip leading `./` before filtering by `pathPrefix` (e.g., `"openspec/"`). `prId` accepts the numeric PR id, a PR URL, or `PR_<number>`.
- **Ref file reads:** `gh api -H "Accept: application/vnd.github.raw" repos/<owner>/<repo>/contents/<encoded-path>?ref=<encoded-ref>` returns raw content. Map 404 / `Not Found` / `no such file` to `null`; other errors throw.
- **Remote lease branches:** `repository.refs(refPrefix: "refs/heads/sdo/impl/", first: 100, after: $cursor)` with `target { ... on Commit { oid committedDate } }` gives branch names (strip `refs/heads/` prefix), tip SHAs, and commit timestamps in a single paginated GraphQL query. `GitOnlyAdapter` reads local `origin/*` refs with `git for-each-ref --format=%(refname)%00%(objectname)%00%(committerdate:iso-strict) refs/remotes/origin/`.
- **PR trailer updates:** Fetch body with `gh pr view <prId> --json body` and `JSON.parse` (avoids `--jq .body` trailing-newline drift), run `upsertSdoPrTrailer`, then `gh pr edit <prId> --body-file -` passing the body through `stdin` so human prose is preserved byte-for-byte outside the `<!-- sdo:v1 ... -->` block.
- **Race detection on lease push:** `git push --force-with-lease=refs/heads/<branch>: ...` fails with `stale info` / `already exists` / `rejected` when the ref appeared concurrently. Map that to `{ ok: false, reason: "already-claimed" }`; other failures map to `"git-error"`. Never retry or overwrite.
- **GraphQL rate limits / errors:** `gh api graphql` may exit 0 with `{ "errors": [...] }`; always parse the JSON envelope and surface `errors[].message` before reading `data`.
- **Workspace type resolution in `@sdo/forge`:** `packages/forge/tsconfig.json` maps `@sdo/core` to `../core/src/index.ts` for `--noEmit` typecheck, and `vitest.config.ts` aliases `@sdo/core` to the core source so tests run before any build. `tsconfig.build.json` resolves the built `@sdo/core` `dist/index.d.ts`; `pnpm -r build` builds packages in topological order (core before forge).
- **Test fixture pattern:** Mock `CommandRunner` and branch on command/args: `queryOf(call).includes("pullRequests")` vs `refs(refPrefix` for GraphQL responses, and `call.args[0]` (`push`, `rev-parse`, `pr`, `show`, `for-each-ref`) for git/gh subcommands.

## Derived Portfolio State Machine (`derivePortfolioState`)
- All 9 states are pure deterministic functions of `graph`, `archivedChanges`, `openPullRequests`, `remoteLeaseBranches`, `forgeAvailable`, `reconcileReasonsByChange`, and `now`.
- PR matching prefers parsed `<!-- sdo:v1 ... -->` trailer `(change, phase)` and falls back to `SDO_BRANCH_PREFIXES` (`sdo/spec/`, `sdo/impl/`, `sdo/chore/`) branch names.
- Lease health: `ageMs = now - lastCommitAt`; older than `staleAfterMs` (default 24h) → `"stale"`. Remote `sdo/impl/<change>` refs with no matching open Impl PR are `"orphaned"` past `orphanGraceMs` (default 10m) and block `ready_to_claim` with `"orphaned-lease"`. Never delete or close stale/orphaned leases automatically.
- `contract` dependencies do not block parallel Draft implementation, but non-draft Impl PRs transition to `needs_reconcile` with `"contract-upstream-not-archived:<change>"` until upstream is archived on `main` and any `reconcileReasonsByChange` entries clear.
