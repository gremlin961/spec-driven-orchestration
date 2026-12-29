# Runbook: `@gremlin961/sdo-*`, `sdo` CLI, MCP Server & Forge Adapters

## Design Rules
- **Stateless execution:** Every `sdo` command and `sdo-mcp` tool computes its result fresh from Git + `ForgeAdapter` — no daemon, no local database, no cache files committed to Git.
- **Machine-readable output:** Every CLI command must support `--json` with stable exit codes so skills, orchestrators, `sdo-mcp`, and GitHub Actions can consume it deterministically.
- **Adapter isolation:** All forge/GitHub I/O goes through `ForgeAdapter` (`@gremlin961/sdo-forge`), with an injectable `CommandRunner` so unit tests run hermetically without network calls.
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

### Verified GraphQL queries & `gh` lessons (`github-forge-adapter` implementation)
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
- **Workspace type resolution in `@gremlin961/sdo-forge`:** `packages/forge/tsconfig.json` maps `@gremlin961/sdo-core` to `../core/src/index.ts` for `--noEmit` typecheck, and `vitest.config.ts` aliases `@gremlin961/sdo-core` to the core source so tests run before any build. `tsconfig.build.json` resolves the built `@gremlin961/sdo-core` `dist/index.d.ts`; `pnpm -r build` builds packages in topological order (core before forge).
- **Test fixture pattern:** Mock `CommandRunner` and branch on command/args: `queryOf(call).includes("pullRequests")` vs `refs(refPrefix` for GraphQL responses, and `call.args[0]` (`push`, `rev-parse`, `pr`, `show`, `for-each-ref`) for git/gh subcommands.

## Derived Portfolio State Machine (`derivePortfolioState`)
- All 9 states are pure deterministic functions of `graph`, `archivedChanges`, `openPullRequests`, `remoteLeaseBranches`, `forgeAvailable`, `reconcileReasonsByChange`, and `now`.
- PR matching prefers parsed `<!-- sdo:v1 ... -->` trailer `(change, phase)` and falls back to `SDO_BRANCH_PREFIXES` (`sdo/spec/`, `sdo/impl/`, `sdo/chore/`) branch names.
- Lease health: `ageMs = now - lastCommitAt`; older than `staleAfterMs` (default 24h) → `"stale"`. Remote `sdo/impl/<change>` refs with no matching open Impl PR are `"orphaned"` past `orphanGraceMs` (default 10m) and block `ready_to_claim` with `"orphaned-lease"`. Never delete or close stale/orphaned leases automatically.
- `contract` dependencies do not block parallel Draft implementation, but non-draft Impl PRs transition to `needs_reconcile` with `"contract-upstream-not-archived:<change>"` until upstream is archived on `main` and any `reconcileReasonsByChange` entries clear.

## Operator-Gated Lease Takeover (`sdo takeover` / `sdo_takeover`)
- **Two CAS-protected modes:**
  - `--mode resume` (default for `stale` open Impl PRs): fetches `origin/sdo/impl/<change>`, checks out at `expectedHeadSha`, commits `chore(sdo): takeover <change> (resume)`, pushes with `--force-with-lease=refs/heads/sdo/impl/<change>:<expectedHeadSha>` (`pushBranchWithExpectedSha`), updates the PR `<!-- sdo:v1 ... -->` trailer, and posts a handoff audit comment. Aborts with `cas-mismatch` and zero PR mutations if the original actor pushed concurrently.
  - `--mode reset` (default for `orphaned` remote branches, optional for `stale` PRs): executes `deleteRemoteBranchWithExpectedSha` **first** (so a concurrent push aborts before any PR is closed), comments on and closes the stale PR (if any, tolerating GitHub auto-close on branch deletion), then creates a fresh lease branch off `origin/main` and opens a replacement Draft PR.
- **Guardrails:** Active leases (`ageMs <= staleAfterMs`) are refused unless `--force` is explicitly passed. In `@gremlin961/sdo-mcp`, `sdo_takeover` defaults `dryRun: true` just like `sdo_claim`.

## Repository Bootstrap & Bundled Assets (`sdo init` / `sdo_init`)
- `packages/cli/scripts/sync-assets.mjs` mirrors canonical `openspec/schemas/sdo/` and all 4 `skills/sdo-*` directories into `packages/cli/assets/` (gitignored, published via `"files": ["dist", "assets"]`).
- `packages/cli/src/assets.test.ts` enforces byte-for-byte parity on every test run, and `@gremlin961/sdo-cli` / `@gremlin961/sdo-mcp` test/build scripts invoke `sync-assets` so clean checkouts (`rm -rf packages/*/dist && pnpm verify`) always pass.
- `sdo init` validates the target is inside a Git repo (`git rev-parse --show-toplevel`), prevents path traversal on `--skills-dir`, validates `--cli-pkg` (defaulting at runtime to `@gremlin961/sdo-cli`'s own `package.json` name), auto-detects `--verify-cmd` (`scripts.verify` → `scripts.test` across `pnpm`/`yarn`/`npm`/`bun`, fallback `"pnpm verify"`), updates `openspec/config.yaml` surgically while preserving comments/`context:`/`rules:`, and writes `AGENTS.md` strictly inside `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` markers. In `@gremlin961/sdo-mcp`, `sdo_init` defaults `dryRun: true`.

## Intra-PR Task Waves & Scope Verification (`sdo tasks` / `sdo_tasks`)
- Shared glob matching (`globsPotentiallyOverlap`, `globMatchesPath`) lives in `@gremlin961/sdo-core` (`packages/core/src/glob.ts`) and is re-exported by `@gremlin961/sdo-conflicts`.
- `parseTasksMarkdown`, `resolveTaskWaves`, and `checkTaskScope` (`packages/core/src/tasks.ts`) parse inline and indented `<!-- sdo: ... -->` YAML blocks (`owns`, `depends_on`, `reads`), ignoring fenced code blocks and inline backtick spans; auto-serialize overlapping `owns` globs and read-after-write edges; treat unannotated tasks as exclusive serial barriers; and reject manager-exclusive paths (`tasks.md`) in `owns`.
- `sdo brief` embeds resolved `taskWaves`; `sdo check` validates active `tasks.md` annotations and emits `TASK_SHARED_SURFACE_OVERLAP` warnings; `sdo tasks <change> --check-scope <task-id> [--base <ref>]` validates git changed/untracked files against declared `owns` globs. `sdo_tasks` is read-only and takes no `dryRun`.

## Stateless MCP Server (`@gremlin961/sdo-mcp`, `sdo-mcp`)
- Zero-dependency newline-delimited JSON-RPC 2.0 MCP stdio server (`packages/mcp/src/protocol.ts`, `tools.ts`) delegating in-process to `@gremlin961/sdo-cli` `runCli`.
- Supports MCP protocol versions `2025-03-26` (default) and `2024-11-05`; intentionally preserves `serverInfo.name = "@sdo/mcp"` per `openspec/specs/sdo-mcp/spec.md`.
- `stdout` emits strictly newline-delimited JSON-RPC 2.0 messages (diagnostics go to `stderr`); every tool returns serialized JSON `content` plus matching `structuredContent`, with `isError: true` on non-zero CLI gate exits. All 3 mutating tools (`sdo_claim`, `sdo_takeover`, `sdo_init`) default `dryRun: true`.

## CI Gate & Merge-Order Hardening
- `.github/workflows/sdo-check.yml` MUST include `ready_for_review` in `on.pull_request.types` (`[opened, synchronize, reopened, ready_for_review]`) so transitioning a Draft PR to Ready for review always re-evaluates `RECONCILE_GATE_BLOCKED`.
- On `pull_request` events for `sdo/{spec,impl,chore}/<change>` branches, CI runs online `pnpm sdo check <change> --ci`. Online `--ci` mode fails closed with `FORGE_UNAVAILABLE_IN_CI` if `ForgeAdapter` degrades offline, and `detectPortfolioConflicts` scopes downstream-owned `contract-drift`/`upstream-contract-archived` errors strictly to `reconcileChange` so downstream lag never deadlocks upstream PRs.
- On `push` to `main` (and non-SDO branches), CI runs `pnpm sdo check --ci --offline` so committed DAG/OpenSpec health is checked without failing `main` due to open downstream Draft PRs.
- **Required GitHub repository setting (TOCTOU protection):** Enable **"Require branches to be up to date before merging"** (or GitHub Merge Queue) in branch protection for `main` so a downstream PR with a green check cannot merge after an upstream contract amendment lands on `main`.

## npm Release Process (`@gremlin961/sdo-*`, OIDC Trusted Publishing)
- Packages publish publicly in lockstep under `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` (`MIT` license, `publishConfig.access: "public"`).
- **GitHub Actions OIDC release (`.github/workflows/release.yml`):** Triggered explicitly on `v[0-9]+.[0-9]+.[0-9]+*` tags or manual `workflow_dispatch` (with optional `dry_run: true`). Never auto-publishes on merge to `main`.
  - Runs on Node 24 (`npm >= 11.5.1`) with `id-token: write` and `contents: write` — **no `NPM_TOKEN` or `NODE_AUTH_TOKEN`** env vars (so npm uses OIDC natively).
  - Verifies lockstep versions across all 5 packages (and tag match `v<version>`), runs `pnpm verify` + OpenSpec validation, packs each package with `pnpm pack` (rewriting `workspace:*` → exact semver and asserting zero `"workspace:"` remain), publishes tarballs via native `npm publish --access public --provenance` in topological order (`core` → `conflicts` → `forge` → `cli` → `mcp`, skipping already-published versions idempotently), and creates the GitHub Release.
- **One-time npmjs.com Trusted Publisher config (per package):** Under each package's Settings → Trusted Publisher → GitHub Actions, set Organization/user `gremlin961`, Repository `spec-driven-orchestration`, Workflow filename `release.yml`, Environment *(blank)*.
- **Version bumps:** Use `pnpm release:bump <patch|minor|major|x.y.z> [--dry-run]` (`scripts/bump-version.mjs`) on a chore PR before tagging. Always run `pnpm release:pack-check` before cutting a release.
