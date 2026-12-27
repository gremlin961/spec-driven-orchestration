## Why

SDO derives all live orchestration state (active claims, lease ownership, staleness, orphaned branches, and change lifecycle status) dynamically from Git and GitHub PRs rather than committing mutable state to Git. Implementing the pluggable `ForgeAdapter` layer, `<!-- sdo:v1 ... -->` PR trailer codec, and derived portfolio FSM in `@sdo/forge` gives `sdo status`, `sdo ready`, `sdo claim`, and multi-human workflows a deterministic, testable forge boundary with explicit offline degradation.

## What Changes

- Add workspace package `packages/forge/` (`@sdo/forge`) depending on `@sdo/core`.
- Define the pluggable `ForgeAdapter` interface separating all forge/GitHub I/O from domain logic, with an injectable `CommandRunner` abstraction for deterministic unit testing.
- Implement `GitHubForgeAdapter` backed by the `gh` CLI and `git`:
  - Single `gh api graphql` query fetching open PR metadata (`headRefName`, `isDraft`, `author`, `labels`, `body`, head commit `committedDate`, `statusCheckRollup`).
  - Targeted PR file listing and ref blob reads scoped to `openspec/` paths.
  - Remote `sdo/impl/*` branch ref listing with tip commit timestamps for orphan-lease detection.
  - Atomic server-side CAS branch push (`git push --force-with-lease=refs/heads/sdo/impl/<change>:`) and Draft PR creation/trailer updates.
- Implement `GitOnlyAdapter` offline fallback that reads local `origin/*` refs when disconnected and explicitly marks forge-derived fields unavailable (`availability: "offline"`).
- Implement `parseSdoPrTrailer` and `upsertSdoPrTrailer` for `<!-- sdo:v1 ... -->` PR description trailers (tolerating unknown keys for forward compatibility and preserving surrounding PR prose).
- Implement `derivePortfolioState` computing the 9-state SDO lifecycle FSM, lease ownership (`author` + `harness`/`agent_id`), staleness (`stale_after`, default `24h`), and orphaned-lease detection (past grace window, default `10m`), strictly change-level with no task-slice metadata.

### Non-Goals

- Structural delta-spec `(capability, requirement)` overlap parsing, `shared_surfaces` glob matching, or contract-drift computation (owned by parallel sibling `delta-conflict-checker`).
- CLI command binaries (`sdo status`, `sdo ready`, `sdo claim`, etc.), agent skills, or CI workflows (owned by Wave 3 `sdo-cli-and-execute-skill`).
- Silent or automatic deletion/closing of another actor's stale or orphaned branch/PR.

## Capabilities

### New Capabilities

- `forge-adapter`: Pluggable `ForgeAdapter` contract, `gh`-backed `GitHubForgeAdapter`, atomic CAS lease push, and explicit offline degradation via `GitOnlyAdapter`.
- `lease-state-machine`: Forward-compatible `<!-- sdo:v1 ... -->` PR metadata trailer parsing/upserting and deterministic derived portfolio FSM with lease ownership, staleness, and orphan-lease detection.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `packages/forge/` (`@sdo/forge`). Zero source-file overlap with parallel sibling `delta-conflict-checker`.
- **Dependencies:** Depends on `sdo-schema-and-core` (`hard`, already archived on `main`). Required as a `hard` dependency by Wave 3 `sdo-cli-and-execute-skill`.
- **Shared Surfaces:** `pnpm-lock.yaml` (if workspace lockfile refreshes during install).
