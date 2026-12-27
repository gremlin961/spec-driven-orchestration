## Why

Two operational edge cases remain under multi-workstream concurrency:
1. When an agent dies mid-branch on an `sdo/impl/<change>` lease, `sdo status` and `sdo ready --include-stale` surface the stale or orphaned lease, but there is no first-class operator-gated takeover mechanic—leaving operators to run manual Git/GitHub surgery to prevent downstream `hard` dependencies from staying wedged.
2. Under concurrent contract churn, `.github/workflows/sdo-check.yml` and `sdo check --ci` have four CI-gate gaps: GitHub's default `pull_request` trigger omits `ready_for_review` (allowing a Draft PR's green check to bypass `RECONCILE_GATE_BLOCKED`), unscoped `sdo check --ci` causes cross-PR CI deadlocks when sibling or downstream PRs enter `needs_reconcile`, `targetChange` conflict filtering currently attributes downstream-owned `contract-drift`/`upstream-contract-archived` errors to the upstream change as well, and `sdo check --ci` fails open when forge access degrades offline.

## What Changes

- **Forge CAS & PR handoff primitives (`@sdo/forge`):**
  - Add `pushBranchWithExpectedSha`, `deleteRemoteBranchWithExpectedSha`, `closePullRequest`, and `commentOnPullRequest` to `ForgeAdapter`, implemented in `GitHubForgeAdapter` (via `git push --force-with-lease=<ref>:<expectedSha>` and `gh pr comment`/`gh pr close`) and explicitly degraded in `GitOnlyAdapter`.
  - Add `"cas-mismatch"` failure reason on CAS push/delete results so takeover aborts safely if the original actor pushed a new commit.
- **Explicit operator-gated lease takeover (`@sdo/cli` & `@sdo/mcp`):**
  - Add `sdo takeover <change> [--mode resume|reset] [--stale-after <duration>] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]`.
  - `--mode resume` (default for stale open Impl PRs): verifies stale lease (or explicit `--force`), checks out `origin/sdo/impl/<change>` at `expectedHeadSha`, commits a lease-handoff commit, pushes via CAS (`--force-with-lease=<ref>:<expectedHeadSha>`), updates the PR `<!-- sdo:v1 ... -->` trailer, and posts an audit handoff comment.
  - `--mode reset` (default for orphaned remote branches, optional for stale PRs): CAS-deletes the remote lease branch **first** (so a newly revived actor's push aborts takeover before any PR is closed), comments on and closes the stale PR (if any), and acquires a fresh lease branch + Draft PR off `origin/main` via atomic claim.
  - Add `sdo_takeover` to `@sdo/mcp` (8th tool) with **`dryRun: true` default**, matching `sdo_claim`'s safe-by-default guardrail.
- **Contract-churn & CI-gate hardening (`@sdo/conflicts`, `@sdo/cli`, `.github/workflows/sdo-check.yml`):**
  - In `detectPortfolioConflicts`, when `targetChange` is specified, scope downstream-owned reconciliation errors (`contract-drift`, `upstream-contract-archived` with `reconcileChange`) to `targetChange === reconcileChange` so upstream PRs are not deadlocked by downstream PRs' reconciliation lag (while preserving `pending-contract-drift` warnings for visibility).
  - In `sdo check --ci`, fail closed with `FORGE_UNAVAILABLE_IN_CI` (exit `1`) when `forgeAvailable === false` unless `--offline` is explicitly passed.
  - In `.github/workflows/sdo-check.yml`:
    - Add `types: [opened, synchronize, reopened, ready_for_review]` to `on.pull_request` so transitioning a Draft PR to Ready for review always re-evaluates `RECONCILE_GATE_BLOCKED`.
    - Derive `<change>` from `github.head_ref` (`sdo/{spec,impl,chore}/<change>`) on `pull_request` events and run `pnpm sdo check <change> --ci` (online, fail-closed); on `push` to `main` or non-SDO branches, run `pnpm sdo check --ci --offline` so open Draft PRs never turn `main` red.
- **Docs & skills alignment:**
  - Update `skills/sdo-dispatch/SKILL.md`, `skills/sdo-execute/SKILL.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md` to document `sdo takeover`, `sdo_takeover`, scoped CI gating, and the recommended GitHub branch-protection setting ("Require branches to be up to date before merging" / Merge Queue) to close the TOCTOU merge race.

### Non-Goals

- Automatic or silent lease stealing by background dispatchers or workers (takeover remains an explicit Tier-3 operator-authorized action).
- Mutating GitHub repository branch-protection rules automatically via API (documented for operator configuration).
- Introducing any database, daemon, or central `portfolio.yaml` state file.

## Capabilities

### New Capabilities

<!-- None; this change extends existing SDO capabilities. -->

### Modified Capabilities

- `forge-adapter`: Add CAS expected-SHA branch push/delete and PR comment/close primitives to `ForgeAdapter`, `GitHubForgeAdapter`, and `GitOnlyAdapter`.
- `conflict-detection`: Scope downstream-owned `contract-drift` and `upstream-contract-archived` errors to `reconcileChange` when `targetChange` is set.
- `sdo-cli`: Add `sdo takeover <change>` (`resume` and `reset` modes) and fail-closed `FORGE_UNAVAILABLE_IN_CI` enforcement in `sdo check --ci`.
- `sdo-mcp`: Add safe-by-default `sdo_takeover` tool (`dryRun: true` default) bringing the MCP server to 8 tools.
- `sdo-skills-and-ci`: Add `ready_for_review` trigger and PR-change-scoped `sdo check` invocation in `.github/workflows/sdo-check.yml`, plus takeover/CI runbook & skill updates.

## Impact

- **Files & Packages:**
  - `packages/forge/` (`adapter.ts`, `github.ts`, `git-only.ts`, `index.ts`, tests)
  - `packages/conflicts/` (`detector.ts`, tests)
  - `packages/cli/` (`args.ts`, `index.ts`, `commands/check.ts`, `commands/takeover.ts`, tests)
  - `packages/mcp/` (`tools.ts`, tests)
  - `.github/workflows/sdo-check.yml`, `skills/sdo-dispatch/SKILL.md`, `skills/sdo-execute/SKILL.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, `JOURNAL.md`
- **Dependencies:** None (all foundational SDO packages and skills are archived on `main`).
- **Shared Surfaces:** `.github/workflows/sdo-check.yml`, `packages/forge/src/adapter.ts`, `packages/cli/src/args.ts`, `packages/cli/src/index.ts`, `packages/mcp/src/tools.ts`, `STATE.md`, `JOURNAL.md`.
